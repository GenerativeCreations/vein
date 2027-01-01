// What takes up the space below a folder. It only reads: names and sizes, never what is in a file.
//
// A thread of its own goes through the folders, the near ones first, so the picture is roughly right at
// once and only gets finer. Links are not followed and other disks are left out, so nothing counts twice.
// Folders that lie only in the cloud are not opened, because looking into one would download it.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { NOTHING = 0, LOOKING = 1, LOOKED = 2, TOO_MUCH = 3 };
enum { BIG = 24, SHOWN = 60 }; // files remembered by name in each folder, and the most things listed
#define MOST 6000000u          // folders, about half a gigabyte of notes

typedef struct { uint64_t total, count, rest, rest_count; uint32_t up, first, kids, file, files, name; } Folder;
typedef struct { uint64_t bytes; uint32_t name; } File;
typedef struct { uint64_t dev, ino; } Seen;
typedef struct {
    Folder *dir; File *file; char *names; Seen *seen;
    size_t dirs, dir_room, files, file_room, used, name_room, seen_n, seen_room;
    uint64_t unread, next; char *root;
    int state, alive, orphan; atomic_int stop;
#ifndef _WIN32
    uint64_t devs[3]; int dev_n; uint64_t like_type, like_blocks;
#endif
} Room;
static Room *g_room;

#ifdef _WIN32
#include <windows.h>
#include <process.h>
static SRWLOCK g_lock = SRWLOCK_INIT;
static void lock(void) { AcquireSRWLockExclusive(&g_lock); }
static void unlock(void) { ReleaseSRWLockExclusive(&g_lock); }
#define THREAD static unsigned __stdcall
#else
#include <dirent.h>
#include <fcntl.h>
#include <pthread.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <unistd.h>
#ifdef __APPLE__
#include <sys/mount.h>
#include <sys/param.h>
#ifndef SF_DATALESS
#define SF_DATALESS 0x40000000
#endif
#else
#include <linux/btrfs.h>
#include <sys/ioctl.h>
#include <sys/vfs.h>
#endif
static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static void lock(void) { pthread_mutex_lock(&g_lock); }
static void unlock(void) { pthread_mutex_unlock(&g_lock); }
#define THREAD static void *
#endif

static void let_go(Room *r) { free(r->dir); free(r->file); free(r->names); free(r->seen); free(r->root); free(r); }

static int grow(void **p, size_t *room, size_t need, size_t each) {
    if (need <= *room) return 1;
    size_t n = *room ? *room : 256; while (n < need) n *= 2;
    void *q = realloc(*p, n * each); if (!q) return 0;
    *p = q; *room = n; return 1;
}

// ---- one folder, gathered without the lock and then added in one go

typedef struct { char *text; size_t used, room; } Text;
typedef struct {
    Text names; uint32_t *kid; size_t kids, kid_room;
    File big[BIG]; int n; uint64_t rest, rest_count; int bad, broke;
} Found;

static uint32_t keep(Found *f, const char *name) {
    size_t n = strlen(name) + 1;
    if (!grow((void **)&f->names.text, &f->names.room, f->names.used + n, 1)) { f->broke = 1; return 0; }
    memcpy(f->names.text + f->names.used, name, n); f->names.used += n;
    return (uint32_t)(f->names.used - n);
}
static void found_dir(Found *f, const char *name) {
    if (!grow((void **)&f->kid, &f->kid_room, f->kids + 1, sizeof *f->kid)) { f->broke = 1; return; }
    f->kid[f->kids++] = keep(f, name);
}
// The largest stay at the front.
static void found_file(Found *f, const char *name, uint64_t bytes) {
    if (f->n == BIG) {
        if (bytes <= f->big[BIG - 1].bytes) { f->rest += bytes; f->rest_count++; return; }
        f->rest += f->big[BIG - 1].bytes; f->rest_count++; f->n--;
    }
    int i = f->n++;
    while (i > 0 && f->big[i - 1].bytes < bytes) { f->big[i] = f->big[i - 1]; i--; }
    f->big[i].bytes = bytes; f->big[i].name = keep(f, name);
}

// Where folder `at` is, as a path. Under the lock.
static char *path_to(Room *r, uint32_t at) {
    size_t n = strlen(r->root) + 2; for (uint32_t i = at; i; i = r->dir[i].up) n += strlen(r->names + r->dir[i].name) + 1;
    char *p = malloc(n); if (!p) return NULL;
    size_t end = n - 1; p[end] = 0;
    for (uint32_t i = at; i; i = r->dir[i].up) {
        const char *s = r->names + r->dir[i].name; size_t k = strlen(s);
        end -= k; memcpy(p + end, s, k);
#ifdef _WIN32
        p[--end] = '\\';
#else
        p[--end] = '/';
#endif
    }
    size_t k = strlen(r->root); while (at && k && (r->root[k - 1] == '/' || r->root[k - 1] == '\\')) k--;
    memmove(p + k, p + end, n - end); memcpy(p, r->root, k);
    return p;
}

#ifdef _WIN32
#ifndef FILE_ATTRIBUTE_RECALL_ON_OPEN
#define FILE_ATTRIBUTE_RECALL_ON_OPEN 0x40000
#endif
#ifndef FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
#define FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS 0x400000
#endif
static wchar_t *wide(const char *p, const wchar_t *leaf) {
    size_t n = strlen(p); int k = MultiByteToWideChar(CP_UTF8, 0, p, -1, NULL, 0); size_t m = leaf ? wcslen(leaf) : 0;
    wchar_t *w = calloc((size_t)k + m + 16, sizeof *w); if (!w) return NULL;
    int drive = n > 1 && p[1] == ':', share = n > 2 && p[0] == '\\' && p[1] == '\\' && p[2] != '?' && p[2] != '.';
    wcscpy(w, drive ? L"\\\\?\\" : share ? L"\\\\?\\UNC" : L"");
    size_t at = wcslen(w);
    MultiByteToWideChar(CP_UTF8, 0, p, -1, w + at, k);
    if (share) memmove(w + at, w + at + 1, (size_t)k * sizeof *w);
    for (wchar_t *c = w; *c; c++) if (*c == L'/') *c = L'\\';
    at = wcslen(w);
    if (leaf) { if (at && w[at - 1] != L'\\') w[at++] = L'\\'; wcscpy(w + at, leaf); }
    return w;
}
static void look_in(Room *r, const char *path, uint32_t at, Found *f) {
    (void)at;
    WIN32_FIND_DATAW d; wchar_t *all = wide(path, L"*");
    HANDLE h = all ? FindFirstFileExW(all, FindExInfoBasic, &d, FindExSearchNameMatch, NULL, FIND_FIRST_EX_LARGE_FETCH) : INVALID_HANDLE_VALUE;
    free(all);
    if (h == INVALID_HANDLE_VALUE) { f->bad = 1; return; }
    do {
        if (!wcscmp(d.cFileName, L".") || !wcscmp(d.cFileName, L"..")) continue;
        DWORD is = d.dwFileAttributes;
        if ((is & FILE_ATTRIBUTE_REPARSE_POINT) && (d.dwReserved0 == IO_REPARSE_TAG_SYMLINK || d.dwReserved0 == IO_REPARSE_TAG_MOUNT_POINT)) continue;
        char name[1024]; if (!WideCharToMultiByte(CP_UTF8, 0, d.cFileName, -1, name, sizeof name, NULL, NULL)) { f->bad = 1; continue; }
        if (is & FILE_ATTRIBUTE_DIRECTORY) { if (!(is & (FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_OFFLINE))) found_dir(f, name); continue; }
        uint64_t bytes = (uint64_t)d.nFileSizeHigh << 32 | d.nFileSizeLow;
        // What is packed, has holes or lies in the cloud takes less room than it says.
        if (is & (FILE_ATTRIBUTE_COMPRESSED | FILE_ATTRIBUTE_SPARSE_FILE | FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS)) {
            wchar_t *w = wide(path, d.cFileName); DWORD high = 0, low = w ? GetCompressedFileSizeW(w, &high) : INVALID_FILE_SIZE;
            if (w && (low != INVALID_FILE_SIZE || GetLastError() == NO_ERROR)) bytes = (uint64_t)high << 32 | low;
            free(w);
        }
        found_file(f, name, bytes);
    } while (!r->stop && !f->broke && FindNextFileW(h, &d));
    FindClose(h);
}
static void start_at(Room *r) { (void)r; }
#else
static void start_at(Room *r) {
    struct stat s; if (stat(r->root, &s)) return;
    r->devs[r->dev_n++] = (uint64_t)s.st_dev;
#ifdef __APPLE__
    // macOS keeps itself and your files on two volumes that look like one.
    if (!strcmp(r->root, "/")) { if (!stat("/System/Volumes/Data", &s)) r->devs[r->dev_n++] = (uint64_t)s.st_dev; }
#else
    struct statfs v; if (!statfs(r->root, &v)) { r->like_type = (uint64_t)v.f_type; r->like_blocks = (uint64_t)v.f_blocks; }
#endif
}
static int same_disk(Room *r, uint64_t dev, const char *path) {
    for (int i = 0; i < r->dev_n; i++) if (r->devs[i] == dev) return 1;
#ifndef __APPLE__
    // Parts of one Btrfs disk have numbers of their own. Those that can't be written to are snapshots, whose files are counted already.
    struct statfs v;
    if (r->like_type != 0x9123683E || statfs(path, &v) || (uint64_t)v.f_type != r->like_type || (uint64_t)v.f_blocks != r->like_blocks) return 0;
    int fd = open(path, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW); __u64 flags = 0;
    if (fd < 0) return 1;
    int snapshot = ioctl(fd, BTRFS_IOC_SUBVOL_GETFLAGS, &flags) == 0 && (flags & BTRFS_SUBVOL_RDONLY);
    close(fd);
    return !snapshot;
#else
    (void)path;
    return 0;
#endif
}
// A file with several names takes its room once.
static int seen_before(Room *r, uint64_t dev, uint64_t ino) {
    if (r->seen_n * 2 >= r->seen_room) {
        size_t n = r->seen_room ? r->seen_room * 2 : 4096; Seen *t = calloc(n, sizeof *t); if (!t) return 0;
        for (size_t i = 0; i < r->seen_room; i++) if (r->seen[i].ino) { size_t k = (size_t)(r->seen[i].ino * 11400714819323198485ull + r->seen[i].dev) & (n - 1); while (t[k].ino) k = (k + 1) & (n - 1); t[k] = r->seen[i]; }
        free(r->seen); r->seen = t; r->seen_room = n;
    }
    size_t k = (size_t)(ino * 11400714819323198485ull + dev) & (r->seen_room - 1);
    while (r->seen[k].ino) { if (r->seen[k].ino == ino && r->seen[k].dev == dev) return 1; k = (k + 1) & (r->seen_room - 1); }
    r->seen[k].ino = ino; r->seen[k].dev = dev; r->seen_n++;
    return 0;
}
static void look_in(Room *r, const char *path, uint32_t at, Found *f) {
    int fd = open(path, O_RDONLY | O_DIRECTORY | O_CLOEXEC | (at ? O_NOFOLLOW : 0));
    DIR *h = fd >= 0 ? fdopendir(fd) : NULL; struct dirent *e; struct stat s;
    if (!h) { if (fd >= 0) close(fd); f->bad = 1; return; }
    while (!r->stop && !f->broke && (e = readdir(h))) {
        const char *name = e->d_name;
        if (!strcmp(name, ".") || !strcmp(name, "..")) continue;
        if (fstatat(fd, name, &s, AT_SYMLINK_NOFOLLOW)) { f->bad = 1; continue; }
        if (S_ISDIR(s.st_mode)) {
#ifdef __APPLE__
            if (s.st_flags & SF_DATALESS) continue;
            if (!strcmp(path, "/System") && !strcmp(name, "Volumes")) continue;
#endif
            int ours = 1;
            if ((uint64_t)s.st_dev != r->devs[0]) {
                size_t n = strlen(path) + strlen(name) + 2; char *p = malloc(n);
                if (!p) { f->broke = 1; break; }
                snprintf(p, n, "%s/%s", path, name); ours = same_disk(r, (uint64_t)s.st_dev, p); free(p);
            }
            if (ours) found_dir(f, name);
        } else if (s.st_nlink < 2 || !S_ISREG(s.st_mode) || !seen_before(r, (uint64_t)s.st_dev, (uint64_t)s.st_ino)) found_file(f, name, (uint64_t)s.st_blocks * 512);
    }
    closedir(h);
}
#endif

// Under the lock. 0 when the computer has no memory left for more.
static int add(Room *r, uint32_t at, Found *f) {
    if (f->broke || r->dirs + f->kids > MOST || r->used + f->names.used > UINT32_MAX) return 0;
    if (!grow((void **)&r->dir, &r->dir_room, r->dirs + f->kids, sizeof *r->dir)
        || !grow((void **)&r->file, &r->file_room, r->files + (size_t)f->n, sizeof *r->file)
        || !grow((void **)&r->names, &r->name_room, r->used + f->names.used + 1, 1)) return 0;
    uint32_t base = (uint32_t)r->used;
    if (f->names.used) memcpy(r->names + base, f->names.text, f->names.used);
    r->used += f->names.used;
    Folder *d = &r->dir[at]; uint64_t bytes = f->rest;
    d->first = (uint32_t)r->dirs; d->kids = (uint32_t)f->kids;
    for (size_t i = 0; i < f->kids; i++) { Folder *k = &r->dir[r->dirs++]; memset(k, 0, sizeof *k); k->up = at; k->name = base + f->kid[i]; }
    d->file = (uint32_t)r->files; d->files = (uint32_t)f->n; d->rest = f->rest; d->rest_count = f->rest_count;
    for (int i = 0; i < f->n; i++) { r->file[r->files].bytes = f->big[i].bytes; r->file[r->files++].name = base + f->big[i].name; bytes += f->big[i].bytes; }
    uint64_t count = (uint64_t)f->n + f->rest_count;
    for (uint32_t i = at;; i = r->dir[i].up) { r->dir[i].total += bytes; r->dir[i].count += count; if (!i) break; }
    r->unread += (uint64_t)f->bad;
    return 1;
}

THREAD work(void *arg) {
    Room *r = arg; Found f; memset(&f, 0, sizeof f);
    start_at(r);
    lock();
    while (!r->stop && r->next < r->dirs) {
        uint32_t at = (uint32_t)r->next; char *path = path_to(r, at);
        unlock();
        f.names.used = 0; f.kids = 0; f.n = 0; f.rest = f.rest_count = 0; f.bad = 0; f.broke = path == NULL;
        if (path) look_in(r, path, at, &f);
        free(path);
        lock();
        if (r->stop) break;
        if (!add(r, at, &f)) { r->state = TOO_MUCH; break; }
        r->next++;
    }
    if (r->state == LOOKING) r->state = LOOKED;
    r->alive = 0;
    int gone = r->orphan;
    unlock();
    free(f.names.text); free(f.kid);
    if (gone) let_go(r);
    return 0;
}

// Starts on a folder; what was known of another one is forgotten. An empty path only forgets.
void vein_room_ask(const uint8_t *p, size_t n) {
    Room *r = NULL;
    if (n && (r = calloc(1, sizeof *r))) {
        r->root = malloc(n + 1);
        if (!r->root || !grow((void **)&r->dir, &r->dir_room, 1, sizeof *r->dir) || !grow((void **)&r->names, &r->name_room, 1, 1)) { let_go(r); r = NULL; }
        else { memcpy(r->root, p, n); r->root[n] = 0; memset(r->dir, 0, sizeof *r->dir); r->names[0] = 0; r->used = 1; r->dirs = 1; r->state = LOOKING; r->alive = 1; }
    }
    lock();
    Room *old = g_room; g_room = r;
    int free_it = 0;
    if (old) { old->stop = 1; old->orphan = 1; free_it = !old->alive; }
    unlock();
    if (free_it) let_go(old);
    if (!r) return;
#ifdef _WIN32
    uintptr_t h = _beginthreadex(NULL, 0, work, r, 0, NULL); int ok = h != 0;
    if (h) { SetThreadPriority((HANDLE)h, THREAD_PRIORITY_BELOW_NORMAL); CloseHandle((HANDLE)h); }
#else
    pthread_t h; int ok = pthread_create(&h, NULL, work, r) == 0; if (ok) pthread_detach(h);
#endif
    if (!ok) { lock(); r->alive = 0; r->state = TOO_MUCH; unlock(); }
}

// 0 nothing, 1 looking, 2 done, 3 stopped for want of memory.
int32_t vein_room_state(uint64_t *bytes, uint64_t *files, uint64_t *unread) {
    *bytes = *files = *unread = 0;
    lock();
    int st = NOTHING;
    if (g_room) { st = g_room->state; *bytes = g_room->dir[0].total; *files = g_room->dir[0].count; *unread = g_room->unread; }
    unlock();
    return st;
}

typedef struct { uint64_t bytes, count; const char *name; uint32_t id; char kind; } Entry;
static int larger(const void *a, const void *b) { const Entry *x = a, *y = b; return x->bytes < y->bytes ? 1 : x->bytes > y->bytes ? -1 : x->id < y->id ? -1 : x->id > y->id; }

// The largest things in folder `id`, as `kind/id/bytes/files/name/` one after another, the largest first.
// The kind is d for a folder, f for a file, and m for everything smaller put together.
size_t vein_room_list(uint32_t id, uint8_t *out, size_t room) {
    size_t at = 0;
    lock();
    Room *r = g_room;
    if (!r || id >= r->dirs) { unlock(); return 0; }
    Folder *d = &r->dir[id];
    Entry *e = malloc(((size_t)d->kids + d->files + 1) * sizeof *e); size_t n = 0;
    if (!e) { unlock(); return 0; }
    for (uint32_t i = 0; i < d->kids; i++) { Folder *k = &r->dir[d->first + i]; e[n++] = (Entry){ k->total, k->count, r->names + k->name, d->first + i, 'd' }; }
    for (uint32_t i = 0; i < d->files; i++) { File *k = &r->file[d->file + i]; e[n++] = (Entry){ k->bytes, 1, r->names + k->name, i, 'f' }; }
    qsort(e, n, sizeof *e, larger);
    uint64_t bytes = d->rest, count = d->rest_count;
    for (size_t i = 0; i < n; i++) {
        if (i >= SHOWN || at + strlen(e[i].name) + 200 > room) { bytes += e[i].bytes; count += e[i].count; continue; }
        at += (size_t)snprintf((char *)out + at, room - at, "%c/%u/%llu/%llu/%s/", e[i].kind, e[i].id, (unsigned long long)e[i].bytes, (unsigned long long)e[i].count, e[i].name);
    }
    if (count && at + 100 < room) at += (size_t)snprintf((char *)out + at, room - at, "m/0/%llu/%llu//", (unsigned long long)bytes, (unsigned long long)count);
    free(e);
    unlock();
    return at;
}

// How large the disk of a folder is, and how much of it is free for you.
int32_t vein_room_disk(const uint8_t *p, size_t n, uint64_t *total, uint64_t *left) {
    *total = *left = 0;
    char *s = malloc(n + 1); if (!s) return 0;
    memcpy(s, p, n); s[n] = 0;
#ifdef _WIN32
    wchar_t *w = wide(s, L""); ULARGE_INTEGER mine, all; int ok = w && GetDiskFreeSpaceExW(w, &mine, &all, NULL); free(w);
    if (ok) { *total = all.QuadPart; *left = mine.QuadPart; }
#else
    struct statvfs v; int ok = statvfs(s, &v) == 0;
    if (ok) { *total = (uint64_t)v.f_blocks * v.f_frsize; *left = (uint64_t)v.f_bavail * v.f_frsize; }
#endif
    free(s);
    return ok;
}

// The top of the disk a folder is on. 0 when that can't be told.
size_t vein_room_top(const uint8_t *p, size_t n, uint8_t *out, size_t room) {
    char *s = malloc(n + 1); size_t k = 0; if (!s) return 0;
    memcpy(s, p, n); s[n] = 0;
#ifdef _WIN32
    wchar_t *w = calloc(n + 8, sizeof *w), *top = calloc(n + 300, sizeof *top);
    // Without the long form in front, so that the answer has none either.
    if (w && top && MultiByteToWideChar(CP_UTF8, 0, s, -1, w, (int)n + 8)) {
        for (wchar_t *c = w; *c; c++) if (*c == L'/') *c = L'\\';
        int m = GetVolumePathNameW(w, top, (DWORD)n + 300) ? WideCharToMultiByte(CP_UTF8, 0, top, -1, (char *)out, (int)room, NULL, NULL) : 0;
        k = m > 0 ? (size_t)m - 1 : 0;
    }
    free(w); free(top);
#elif defined __APPLE__
    struct statfs v;
    if (!statfs(s, &v)) {
        const char *top = !strncmp(v.f_mntonname, "/System/Volumes/", 16) ? "/" : v.f_mntonname;
        k = strlen(top); if (k > room) k = 0; memcpy(out, top, k);
    }
#else
    char *real = realpath(s, NULL); struct stat here, up;
    if (real && !stat(real, &here)) {
        for (;;) {
            char *cut = strrchr(real, '/'); if (!cut || !real[1]) break;
            char was = cut == real ? real[1] : '/';
            if (cut == real) real[1] = 0; else *cut = 0;
            if (stat(real, &up) || up.st_dev != here.st_dev) { if (cut == real) real[1] = was; else *cut = was; break; }
        }
        k = strlen(real); if (k > room) k = 0; memcpy(out, real, k);
    }
#endif
    free(s);
#if !defined _WIN32 && !defined __APPLE__
    free(real);
#endif
    return k;
}
