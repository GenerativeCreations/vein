// Copies files and folders on a thread of its own, so the window never waits for a disk.
//
// One thing at a time, a file or a whole folder. The system's own copy call does the work, so dates,
// rights, tags and the mark of having come from the internet all come along. Nothing is ever written
// over: a name already there is a failure. A link is copied as a link, so a copy cannot loop.
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include "zip.h"
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { IDLE = 0, RUNNING = 1, DONE = 2, PARTLY = 3, STOPPED = 4 };
static volatile int g_state, g_stop;
static volatile uint64_t g_bytes, g_total, g_bad;
static uint64_t g_before; // bytes of the files already finished
static int g_gone;

#ifdef _WIN32
#include <windows.h>
#include <process.h>
#include <shellapi.h>
typedef wchar_t Ch;
#define SEP L"\\"
#define THREAD static unsigned __stdcall

// The long form of a path, which has no limit of 260 characters.
static Ch *path_of(const uint8_t *p, size_t n) {
    int k = MultiByteToWideChar(CP_UTF8, 0, (const char *)p, (int)n, NULL, 0);
    Ch *w = calloc((size_t)k + 16, sizeof *w);
    if (!w || k <= 0) { free(w); return NULL; }
    int drive = n > 2 && p[1] == ':', share = n > 2 && p[0] == '\\' && p[1] == '\\' && p[2] != '?' && p[2] != '.';
    wcscpy(w, drive ? L"\\\\?\\" : share ? L"\\\\?\\UNC" : L"");
    size_t at = wcslen(w);
    MultiByteToWideChar(CP_UTF8, 0, (const char *)p, (int)n, w + at, k);
    if (share) memmove(w + at, w + at + 1, (size_t)k * sizeof *w); // "\\server" loses one of its two strokes
    for (Ch *c = w; *c; c++) if (*c == L'/') *c = L'\\';
    return w;
}
static Ch *below(const Ch *dir, const Ch *leaf) {
    size_t a = wcslen(dir), b = wcslen(leaf); Ch *w = malloc((a + b + 2) * sizeof *w);
    if (w) { memcpy(w, dir, a * sizeof *w); if (a && w[a - 1] != L'\\') w[a++] = L'\\'; memcpy(w + a, leaf, (b + 1) * sizeof *w); }
    return w;
}
static DWORD CALLBACK told(LARGE_INTEGER size, LARGE_INTEGER at, LARGE_INTEGER s, LARGE_INTEGER sat, DWORD n, DWORD why, HANDLE a, HANDLE b, LPVOID p) {
    (void)size; (void)s; (void)sat; (void)n; (void)why; (void)a; (void)b; (void)p;
    g_bytes = g_before + (uint64_t)at.QuadPart;
    return g_stop ? PROGRESS_CANCEL : PROGRESS_CONTINUE;
}
static int link_tag(const WIN32_FIND_DATAW *d) { return (d->dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && (d->dwReserved0 == IO_REPARSE_TAG_SYMLINK || d->dwReserved0 == IO_REPARSE_TAG_MOUNT_POINT); }
static int look(const Ch *p, WIN32_FIND_DATAW *d) {
    HANDLE h = FindFirstFileW(p, d);
    if (h == INVALID_HANDLE_VALUE) return 0;
    FindClose(h);
    return 1;
}
typedef void (*Each)(const Ch *from, const Ch *to, const WIN32_FIND_DATAW *d);
static void inside(const Ch *from, const Ch *to, Each each) {
    WIN32_FIND_DATAW d; Ch *all = below(from, L"*");
    HANDLE h = all ? FindFirstFileW(all, &d) : INVALID_HANDLE_VALUE;
    free(all);
    if (h == INVALID_HANDLE_VALUE) { g_bad++; return; }
    do {
        if (!wcscmp(d.cFileName, L".") || !wcscmp(d.cFileName, L"..")) continue;
        Ch *a = below(from, d.cFileName), *b = to ? below(to, d.cFileName) : NULL;
        if (a && (b || !to)) each(a, b, &d); else g_bad++;
        free(a); free(b);
    } while (!g_stop && FindNextFileW(h, &d));
    FindClose(h);
}
static void weigh(const Ch *from, const Ch *to, const WIN32_FIND_DATAW *d) {
    (void)to;
    if (link_tag(d)) return;
    if (d->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) inside(from, NULL, weigh);
    else g_total += (uint64_t)d->nFileSizeHigh << 32 | d->nFileSizeLow;
}
static void copy(const Ch *from, const Ch *to, const WIN32_FIND_DATAW *d) {
    if (d->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
        // With a folder to go by, Windows also copies its looks, and a link to a folder stays a link.
        if (!CreateDirectoryExW(from, to, NULL) && (link_tag(d) || !CreateDirectoryW(to, NULL))) { g_bad++; return; }
        if (link_tag(d)) return;
        inside(from, to, copy);
        HANDLE h = CreateFileW(to, FILE_WRITE_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, NULL);
        if (h != INVALID_HANDLE_VALUE) { SetFileTime(h, NULL, NULL, &d->ftLastWriteTime); CloseHandle(h); }
        return;
    }
    BOOL no = FALSE;
    if (!CopyFileExW(from, to, told, NULL, &no, COPY_FILE_FAIL_IF_EXISTS | COPY_FILE_COPY_SYMLINK | COPY_FILE_ALLOW_DECRYPTED_DESTINATION)) { if (!g_stop) g_bad++; return; }
    g_before += (uint64_t)d->nFileSizeHigh << 32 | d->nFileSizeLow; g_bytes = g_before;
}
static void erase(const Ch *p, const Ch *to, const WIN32_FIND_DATAW *d) {
    (void)to;
    int stop = g_stop; g_stop = 0; // tidying up is finished even after a stop
    if (d->dwFileAttributes & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(p, d->dwFileAttributes & ~(DWORD)FILE_ATTRIBUTE_READONLY);
    if (d->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) { if (!link_tag(d)) inside(p, NULL, erase); if (!RemoveDirectoryW(p)) g_bad++; }
    else if (!DeleteFileW(p)) g_bad++;
    g_stop = stop;
}
typedef WIN32_FIND_DATAW Facts;
#else
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __APPLE__
#include <copyfile.h>
#else
#include <sys/xattr.h>
#endif
typedef char Ch;
#define THREAD static void *

static Ch *path_of(const uint8_t *p, size_t n) { Ch *s = malloc(n + 1); if (s) { memcpy(s, p, n); s[n] = 0; } return s; }
static Ch *below(const Ch *dir, const Ch *leaf) {
    size_t n = strlen(dir) + strlen(leaf) + 2; Ch *s = malloc(n);
    if (s) snprintf(s, n, "%s%s%s", dir, *dir && dir[strlen(dir) - 1] == '/' ? "" : "/", leaf);
    return s;
}
typedef struct stat Facts;
static int look(const Ch *p, Facts *d) { return lstat(p, d) == 0; }
typedef void (*Each)(const Ch *from, const Ch *to, const Facts *d);
static void inside(const Ch *from, const Ch *to, Each each) {
    DIR *h = opendir(from);
    if (!h) { g_bad++; return; }
    for (struct dirent *e; !g_stop && (e = readdir(h));) {
        if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
        Ch *a = below(from, e->d_name), *b = to ? below(to, e->d_name) : NULL; Facts d;
        if (a && (b || !to) && look(a, &d)) each(a, b, &d); else g_bad++;
        free(a); free(b);
    }
    closedir(h);
}
static void weigh(const Ch *from, const Ch *to, const Facts *d) {
    (void)to;
    if (S_ISDIR(d->st_mode)) inside(from, NULL, weigh); else if (S_ISREG(d->st_mode)) g_total += (uint64_t)d->st_size;
}
#ifdef __APPLE__
static int told(int what, int stage, copyfile_state_t s, const char *a, const char *b, void *p) {
    (void)a; (void)b; (void)p;
    off_t at = 0;
    if (what == COPYFILE_COPY_DATA && stage == COPYFILE_PROGRESS && copyfile_state_get(s, COPYFILE_STATE_COPIED, &at) == 0) g_bytes = g_before + (uint64_t)at;
    return g_stop ? COPYFILE_QUIT : COPYFILE_CONTINUE;
}
// On the same disk this shares the bytes until one of the two changes, so even a film is there at once.
static int copy_one(const Ch *from, const Ch *to, const Facts *d) {
    (void)d;
    copyfile_state_t s = copyfile_state_alloc();
    copyfile_state_set(s, COPYFILE_STATE_STATUS_CB, (const void *)told);
    int ok = copyfile(from, to, s, COPYFILE_CLONE) == 0;
    copyfile_state_free(s);
    return ok;
}
static void looks_like(const Ch *from, const Ch *to, const Facts *d) { (void)d; copyfile(from, to, NULL, COPYFILE_METADATA | COPYFILE_NOFOLLOW); }
#else
static void looks_like(const Ch *from, const Ch *to, const Facts *d) {
    char names[4096], v[4096]; ssize_t n = llistxattr(from, names, sizeof names);
    for (ssize_t i = 0; i < n; i += (ssize_t)strlen(names + i) + 1) { ssize_t k = lgetxattr(from, names + i, v, sizeof v); if (k >= 0) lsetxattr(to, names + i, v, (size_t)k, 0); }
    chmod(to, d->st_mode & 07777);
    struct timespec t[2] = { d->st_atim, d->st_mtim }; utimensat(AT_FDCWD, to, t, 0);
}
static int copy_one(const Ch *from, const Ch *to, const Facts *d) {
    if (S_ISLNK(d->st_mode)) { char at[4096]; ssize_t n = readlink(from, at, sizeof at - 1); if (n < 0) return 0; at[n] = 0; return symlink(at, to) == 0; }
    int a = open(from, O_RDONLY | O_CLOEXEC | O_NOFOLLOW), b = a < 0 ? -1 : open(to, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600), ok = b >= 0;
    char *room = ok ? malloc(1 << 20) : NULL; ssize_t n = 0; uint64_t at = 0;
    while (ok && room && !g_stop && (n = read(a, room, 1 << 20)) > 0) {
        for (ssize_t i = 0; ok && i < n;) { ssize_t k = write(b, room + i, (size_t)(n - i)); if (k <= 0) ok = 0; else i += k; }
        g_bytes = g_before + (at += (uint64_t)n);
    }
    ok = ok && room && n == 0 && !g_stop;
    free(room);
    if (a >= 0) close(a);
    if (b >= 0) { if (close(b)) ok = 0; if (ok) looks_like(from, to, d); else unlink(to); }
    return ok;
}
#endif
static void copy(const Ch *from, const Ch *to, const Facts *d) {
    if (S_ISDIR(d->st_mode)) {
        if (mkdir(to, 0700)) { g_bad++; return; }
        inside(from, to, copy);
        looks_like(from, to, d);
        return;
    }
    if (!S_ISREG(d->st_mode) && !S_ISLNK(d->st_mode)) { g_bad++; return; }
    if (!copy_one(from, to, d)) { if (!g_stop) g_bad++; return; }
    if (S_ISREG(d->st_mode)) { g_before += (uint64_t)d->st_size; g_bytes = g_before; }
}
static void erase(const Ch *p, const Ch *to, const Facts *d) {
    (void)to;
    int stop = g_stop; g_stop = 0;
    if (S_ISDIR(d->st_mode)) { if (!(d->st_mode & S_IWUSR)) chmod(p, 0700); inside(p, NULL, erase); if (rmdir(p)) g_bad++; }
    else if (unlink(p)) g_bad++;
    g_stop = stop;
}
#endif

// ---- packing: the same walk, into one ZIP

static VeinZip *g_zip;
#ifdef _WIN32
static char *utf8(const Ch *w) { int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL); char *s = malloc((size_t)n + 2); if (s) WideCharToMultiByte(CP_UTF8, 0, w, -1, s, n, NULL, NULL); return s; }
static const Ch *leaf_of(const Ch *p) { const Ch *a = wcsrchr(p, L'\\'); return a ? a + 1 : p; }
static int is_dir(const Facts *d) { return (d->dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0; }
static uint32_t mode_of(const Facts *d) { return is_dir(d) ? 040755 : 0100644; }
static uint64_t bytes_of(const Facts *d) { return (uint64_t)d->nFileSizeHigh << 32 | d->nFileSizeLow; }
static int64_t time_of(const Facts *d) { return (int64_t)((((uint64_t)d->ftLastWriteTime.dwHighDateTime << 32 | d->ftLastWriteTime.dwLowDateTime) - 116444736000000000ull) / 10000000); }
static FILE *open_as(const Ch *p, const char *how) { return _wfopen(p, *how == 'r' ? L"rb" : L"wbx"); }
static void drop(const Ch *p) { DeleteFileW(p); }
#else
static char *utf8(const Ch *p) { size_t n = strlen(p); char *s = malloc(n + 2); if (s) memcpy(s, p, n + 1); return s; }
static const Ch *leaf_of(const Ch *p) { const Ch *a = strrchr(p, '/'); return a ? a + 1 : p; }
static int is_dir(const Facts *d) { return S_ISDIR(d->st_mode); }
static uint32_t mode_of(const Facts *d) { return (uint32_t)d->st_mode; }
static uint64_t bytes_of(const Facts *d) { return (uint64_t)d->st_size; }
static int64_t time_of(const Facts *d) { return (int64_t)d->st_mtime; }
static FILE *open_as(const Ch *p, const char *how) { return fopen(p, how); }
static void drop(const Ch *p) { unlink(p); }
#endif
// `to` is the name inside the archive, as a path of this system.
static void pack_one(const Ch *from, const Ch *to, const Facts *d) {
    char *name = utf8(to);
    if (!name) { g_bad++; return; }
#ifdef _WIN32
    for (char *c = name; *c; c++) if (*c == '\\') *c = '/';
    if (link_tag(d) && is_dir(d)) { g_bad++; free(name); return; } // Windows' ZIP folders have no links
#else
    if (S_ISLNK(d->st_mode)) {
        char at[4096]; ssize_t n = readlink(from, at, sizeof at);
        if (n <= 0 || !vein_zip_begin(g_zip, name, mode_of(d), time_of(d), 0) || !vein_zip_data(g_zip, (uint8_t *)at, (size_t)n) || !vein_zip_end(g_zip)) g_bad++;
        free(name); return;
    }
    if (!S_ISREG(d->st_mode) && !S_ISDIR(d->st_mode)) { g_bad++; free(name); return; }
#endif
    if (is_dir(d)) {
        strcat(name, "/");
        if (!vein_zip_begin(g_zip, name, mode_of(d), time_of(d), 0) || !vein_zip_end(g_zip)) g_bad++;
        else inside(from, to, pack_one);
    } else {
        // A file that can't be read is left out, not put in empty.
        FILE *f = open_as(from, "rb"); static uint8_t room[1 << 18]; size_t n = f ? fread(room, 1, sizeof room, f) : 0;
        if (!f || ferror(f) || !vein_zip_begin(g_zip, name, mode_of(d), time_of(d), bytes_of(d))) g_bad++;
        else {
            while (n && !g_stop && vein_zip_data(g_zip, room, n)) { g_bytes = g_before += n; n = fread(room, 1, sizeof room, f); }
            if (ferror(f)) g_bad++;
            if (!vein_zip_end(g_zip)) g_bad++;
        }
        if (f) fclose(f);
    }
    free(name);
}

typedef struct { Ch *from, *to; } Trip;
typedef struct { Ch **from; size_t n; Ch *to; } Bundle;
THREAD pack_work(void *arg) {
    Bundle *b = arg; int end = PARTLY;
    for (size_t i = 0; i < b->n && !g_stop; i++) { Facts d; if (look(b->from[i], &d)) weigh(b->from[i], NULL, &d); }
    g_bad = 0;
    FILE *f = open_as(b->to, "wbx");
    if (f && (g_zip = vein_zip_open(f))) {
        for (size_t i = 0; i < b->n && !g_stop; i++) { Facts d; if (look(b->from[i], &d)) pack_one(b->from[i], leaf_of(b->from[i]), &d); else g_bad++; }
        int ok = vein_zip_close(g_zip); g_zip = NULL;
        if (fclose(f)) ok = 0;
        end = g_stop ? STOPPED : ok && !g_bad ? DONE : PARTLY;
        // An archive with something missing is worse than none.
        if (end != DONE) drop(b->to);
    }
    for (size_t i = 0; i < b->n; i++) free(b->from[i]);
    free(b->from); free(b->to); free(b);
    g_state = end;
    return 0;
}

static int spawn(
#ifdef _WIN32
    unsigned (__stdcall *what)(void *),
#else
    void *(*what)(void *),
#endif
    void *arg) {
#ifdef _WIN32
    uintptr_t h = _beginthreadex(NULL, 0, what, arg, 0, NULL); if (h) CloseHandle((HANDLE)h);
    return h != 0;
#else
    pthread_t h; int ok = pthread_create(&h, NULL, what, arg) == 0; if (ok) pthread_detach(h);
    return ok;
#endif
}

// Packs the files named, one a line, into a new archive. Asked about and stopped like a copy.
int32_t vein_pack(const uint8_t *p, size_t n, const uint8_t *to, size_t m) {
    if (g_state == RUNNING) return 0;
    Bundle *b = calloc(1, sizeof *b); size_t lines = 1;
    for (size_t i = 0; i < n; i++) lines += p[i] == '\n';
    if (!b || !(b->from = calloc(lines, sizeof *b->from)) || !(b->to = path_of(to, m))) return 0;
    for (size_t i = 0, start = 0; i <= n; i++) if (i == n || p[i] == '\n') { if (i > start) { Ch *one = path_of(p + start, i - start); if (one) b->from[b->n++] = one; } start = i + 1; }
    g_stop = 0; g_bytes = g_total = g_bad = g_before = 0; g_state = RUNNING;
    if (spawn(pack_work, b)) return 1;
    g_state = IDLE;
    return 0;
}

// ---- how big a folder is, for Get Info. A new question ends the one before.

static volatile uint32_t g_ask; static volatile uint64_t g_sum, g_count; static volatile int g_summed;
static void count_in(const Ch *dir, uint32_t mine) {
#ifdef _WIN32
    WIN32_FIND_DATAW d; Ch *all = below(dir, L"*"); HANDLE h = all ? FindFirstFileW(all, &d) : INVALID_HANDLE_VALUE; free(all);
    if (h == INVALID_HANDLE_VALUE) return;
    do {
        if (!wcscmp(d.cFileName, L".") || !wcscmp(d.cFileName, L"..")) continue;
        const Ch *name = d.cFileName;
#else
    DIR *h = opendir(dir); struct dirent *e; Facts d;
    if (!h) return;
    while (mine == g_ask && (e = readdir(h))) {
        if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
        const Ch *name = e->d_name;
#endif
        Ch *a = below(dir, name);
        if (!a) continue;
#ifndef _WIN32
        if (!look(a, &d)) { free(a); continue; }
#else
        if (link_tag(&d)) { free(a); continue; }
#endif
        if (mine == g_ask) { g_count++; if (is_dir(&d)) count_in(a, mine); else g_sum += bytes_of(&d); }
        free(a);
#ifdef _WIN32
    } while (mine == g_ask && FindNextFileW(h, &d));
    FindClose(h);
#else
    }
    closedir(h);
#endif
}
typedef struct { Ch *dir; uint32_t mine; } Weighing;
THREAD weigh_work(void *arg) {
    Weighing *w = arg;
    count_in(w->dir, w->mine);
    if (w->mine == g_ask) g_summed = 1;
    free(w->dir); free(w);
    return 0;
}
void vein_weigh(const uint8_t *p, size_t n) {
    g_ask++; g_sum = g_count = 0; g_summed = 0;
    if (!n) return;
    Weighing *w = calloc(1, sizeof *w);
    if (w && (w->dir = path_of(p, n))) { w->mine = g_ask; if (spawn(weigh_work, w)) return; }
    g_summed = 1;
}
int32_t vein_weighed(uint64_t *bytes, uint64_t *count) { *bytes = g_sum; *count = g_count; return g_summed; }

THREAD work(void *arg) {
    Trip *t = arg; Facts d, had;
    int end = PARTLY;
    if (!look(t->from, &d) || look(t->to, &had)) g_bad++;
    else {
        weigh(t->from, NULL, &d);
        g_bad = 0; // what cannot be read is counted once, by the copy
        if (!g_stop) copy(t->from, t->to, &d);
        if (g_stop) { if (look(t->to, &had)) erase(t->to, NULL, &had); end = STOPPED; }
        // The original goes only when every single thing arrived.
        else if (g_bad == 0) { if (g_gone) erase(t->from, NULL, &d); end = g_bad ? PARTLY : DONE; }
    }
    free(t->from); free(t->to); free(t);
    g_state = end;
    return 0;
}

int32_t vein_carry(const uint8_t *from, size_t n, const uint8_t *to, size_t m, uint32_t gone) {
    if (g_state == RUNNING) return 0;
    Trip *t = calloc(1, sizeof *t); if (!t) return 0;
    t->from = path_of(from, n); t->to = path_of(to, m);
    if (!t->from || !t->to) { free(t->from); free(t->to); free(t); return 0; }
    g_stop = 0; g_bytes = g_total = g_bad = g_before = 0; g_gone = gone != 0; g_state = RUNNING;
    int ok = spawn(work, t);
    if (!ok) { free(t->from); free(t->to); free(t); g_state = IDLE; }
    return ok;
}
int32_t vein_carry_state(uint64_t *bytes, uint64_t *total) { *bytes = g_bytes; *total = g_total; return g_state; }
void vein_carry_stop(void) { g_stop = 1; }
