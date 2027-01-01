// What changed in an unpacked archive goes back into it. Part of brain.c.
//
// A tree is what a folder holds at one moment. Two of them, from when the archive was unpacked and from now,
// say what changed. Everything else is taken over from the old archive byte for byte.
#include "zip.h"
#ifdef _WIN32
#define SEEK(f, n, w) _fseeki64(f, n, w)
#define TELL(f) _ftelli64(f)
#else
#define SEEK(f, n, w) fseeko(f, n, w)
#define TELL(f) ftello(f)
#endif

enum { L_FILE = 1, L_DIR = 2, L_LINK = 3 };
// Names have `/` between their parts, and none at either end.
typedef struct { char *name; int kind; uint32_t mode; uint64_t size; int64_t time; int done; } Leaf;
typedef struct { Leaf *all; size_t n, room; int bad; } Tree;

static void tree_end(Tree *t) { for (size_t i = 0; i < t->n; i++) free(t->all[i].name); free(t->all); memset(t, 0, sizeof *t); }
static void tree_add(Tree *t, const char *name, int kind, uint32_t mode, uint64_t size, int64_t time) {
    if (t->n == t->room) { size_t r = t->room ? t->room * 2 : 256; Leaf *a = realloc(t->all, r * sizeof *a); if (!a) { t->bad = 1; return; } t->all = a; t->room = r; }
    char *s = malloc(strlen(name) + 1); if (!s) { t->bad = 1; return; }
    strcpy(s, name); t->all[t->n++] = (Leaf){ s, kind, mode, size, time, 0 };
}
static void tree_walk(Tree *t, const char *dir, const char *under, int deep) {
    if (deep > 60) { t->bad = 1; return; }
    char *p = malloc(12000), *q = p + 6000; if (!p) { t->bad = 1; return; }
#ifdef _WIN32
    snprintf(p, 6000, "%s\\*", dir);
    WIN32_FIND_DATAW d; wchar_t *w = to_wide(p); HANDLE h = w ? FindFirstFileW(w, &d) : INVALID_HANDLE_VALUE; free(w);
    if (h == INVALID_HANDLE_VALUE) { t->bad = 1; free(p); return; }
    do {
        if (!wcscmp(d.cFileName, L".") || !wcscmp(d.cFileName, L"..")) continue;
        char leaf[800]; WideCharToMultiByte(CP_UTF8, 0, d.cFileName, -1, leaf, sizeof leaf, NULL, NULL);
        if (d.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
        int kind = d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY ? L_DIR : L_FILE; uint32_t mode = kind == L_DIR ? 0755 : 0644;
        uint64_t size = ((uint64_t)d.nFileSizeHigh << 32) | d.nFileSizeLow;
        int64_t time = (int64_t)(((uint64_t)d.ftLastWriteTime.dwHighDateTime << 32 | d.ftLastWriteTime.dwLowDateTime) - 116444736000000000ull) * 100;
#else
    DIR *h = opendir(dir);
    if (!h) { t->bad = 1; free(p); return; }
    for (struct dirent *e; (e = readdir(h));) {
        const char *leaf = e->d_name; struct stat s;
        // Finder leaves these behind in every folder it looks at.
        if (!strcmp(leaf, ".") || !strcmp(leaf, "..") || !strcmp(leaf, ".DS_Store")) continue;
        snprintf(p, 6000, "%s/%s", dir, leaf);
        if (lstat(p, &s)) continue;
        int kind = S_ISDIR(s.st_mode) ? L_DIR : S_ISLNK(s.st_mode) ? L_LINK : S_ISREG(s.st_mode) ? L_FILE : 0; uint32_t mode = s.st_mode & 07777;
        if (!kind) continue;
        uint64_t size = (uint64_t)s.st_size;
#ifdef __APPLE__
        int64_t time = (int64_t)s.st_mtimespec.tv_sec * 1000000000 + s.st_mtimespec.tv_nsec;
#else
        int64_t time = (int64_t)s.st_mtim.tv_sec * 1000000000 + s.st_mtim.tv_nsec;
#endif
#endif
        snprintf(p, 6000, "%s" SEP "%s", dir, leaf); snprintf(q, 6000, "%s%s%s", under, *under ? "/" : "", leaf);
        // A folder's own date changes with what is in it, which is told apart already.
        tree_add(t, q, kind, mode, kind == L_DIR ? 0 : size, kind == L_DIR ? 0 : time);
        if (kind == L_DIR) tree_walk(t, p, q, deep + 1);
#ifdef _WIN32
    } while (FindNextFileW(h, &d));
    FindClose(h);
#else
    }
    closedir(h);
#endif
    free(p);
}
static int by_leaf(const void *a, const void *b) { return strcmp(((const Leaf *)a)->name, ((const Leaf *)b)->name); }
static Tree tree_of(const char *dir) { Tree t = { 0 }; tree_walk(&t, dir, "", 0); if (t.n) qsort(t.all, t.n, sizeof *t.all, by_leaf); return t; }
static Leaf *tree_find(const Tree *t, const char *name) { Leaf k = { .name = (char *)name }; return t->n ? bsearch(&k, t->all, t->n, sizeof *t->all, by_leaf) : NULL; }
static int leaf_same(const Leaf *a, const Leaf *b) { return a->kind == b->kind && a->size == b->size && a->time == b->time && (a->kind == L_LINK || a->mode == b->mode); }
static uint64_t tree_mark(const Tree *t) {
    uint64_t h = 1469598103934665603ull;
    for (size_t i = 0; i < t->n; i++) {
        const Leaf *l = &t->all[i]; uint64_t v[4] = { (uint64_t)l->kind, l->size, (uint64_t)l->time, l->mode };
        for (const char *c = l->name; *c; c++) h = (h ^ (uint8_t)*c) * 1099511628211ull;
        for (size_t k = 0; k < sizeof v; k++) h = (h ^ ((uint8_t *)v)[k]) * 1099511628211ull;
    }
    return h;
}

// ---- what becomes of a file in the archive

enum { R_KEEP, R_DROP, R_ANEW };
typedef struct { const char *dir; Tree *was, *now; int odd; } Change; // odd: names were spelled differently when they were unpacked

// The name a file of the archive got in the folder. `n` bytes of room.
static void seen_name(const char *in, char *out, size_t n) {
    while (in[0] == '/' || (in[0] == '.' && in[1] == '/')) in += in[0] == '/' ? 1 : 2;
    size_t k = 0;
    for (; *in && k + 1 < n; in++) {
        if (*in == '/' && (in[1] == '/' || !in[1])) continue;
        if (*in == '/' && in[1] == '.' && (in[2] == '/' || !in[2])) { in++; continue; }
        char c = *in;
#ifdef _WIN32
        if (strchr(":*?\"<>|\\", c) || (uint8_t)c < 32) c = '_';
#endif
        out[k++] = c;
    }
    out[k] = 0;
    if (!strcmp(out, ".")) out[0] = 0;
}
static int gone(const Change *c, const char *name) { Leaf *w = tree_find(c->was, name), *n = tree_find(c->now, name); return w && (!n || n->kind != w->kind); }
static int verdict(Change *c, const char *name, Leaf **anew) {
    Leaf *w = tree_find(c->was, name), *n = tree_find(c->now, name); *anew = NULL;
    if (!*name) return R_KEEP; // the folder itself
    if (n && n->done && n->kind != L_DIR) return n->done == 2 ? R_KEEP : R_DROP; // named twice
    if (n && (!w || !leaf_same(w, n))) { n->done = 1; *anew = n; return R_ANEW; }
    if (n) { n->done = 2; return R_KEEP; }
    if (w) return R_DROP;
    // It never showed in the folder, so nobody took it out, unless the folder it lies in is gone.
    char up[4096]; snprintf(up, sizeof up, "%s", name);
    for (char *s; (s = strrchr(up, '/'));) { *s = 0; if (gone(c, up)) return R_DROP; }
    // What a Mac adds to a file goes with it.
    if (!strncmp(name, "__MACOSX/", 9)) {
        snprintf(up, sizeof up, "%s", name + 9); char *s = strrchr(up, '/'); s = s ? s + 1 : up;
        if (s[0] == '.' && s[1] == '_') { memmove(s, s + 2, strlen(s + 2) + 1); if (gone(c, up)) return R_DROP; }
    }
    return R_KEEP;
}
// Whether anything unpacked has no file in the archive by that name. `seen` holds the names there, as they came out.
static int spelled_odd(const Tree *was, Tree *seen) {
    if (seen->n) qsort(seen->all, seen->n, sizeof *seen->all, by_leaf);
    for (size_t i = 0; i < was->n; i++) if (was->all[i].kind != L_DIR && !tree_find(seen, was->all[i].name)) return 1;
    return 0;
}
static int has_child(const Tree *t, size_t i) { size_t n = strlen(t->all[i].name); return i + 1 < t->n && !strncmp(t->all[i + 1].name, t->all[i].name, n) && t->all[i + 1].name[n] == '/'; }
// Folders that hold something need no line of their own when they had none before.
static int worth(const Change *c, size_t i) { const Leaf *l = &c->now->all[i]; return !l->done && !(l->kind == L_DIR && has_child(c->now, i) && (tree_find(c->was, l->name) || c->odd)); }

static void leaf_path(const Change *c, const Leaf *l, char *p, size_t n) {
    snprintf(p, n, "%s" SEP "%s", c->dir, l->name);
#ifdef _WIN32
    for (char *s = p + strlen(c->dir); *s; s++) if (*s == '/') *s = '\\';
#endif
}
static size_t link_of(const Change *c, const Leaf *l, char *to, size_t n) {
#ifdef _WIN32
    (void)c; (void)l; (void)to; (void)n; return 0;
#else
    char p[6000]; leaf_path(c, l, p, sizeof p); ssize_t k = readlink(p, to, n - 1); if (k < 0) k = 0;
    to[k] = 0; return (size_t)k;
#endif
}
static uint64_t le_n(const uint8_t *p, int n) { uint64_t v = 0; while (n--) v = v << 8 | p[n]; return v; }

// Unpacking and saving change what a file may do a little. What the archive says stands, unless it became a program or stopped being one.
static uint32_t mode_for(const Change *c, const Leaf *now, uint32_t had) {
#ifndef _WIN32
    Leaf *w = tree_find(c->was, now->name);
    if (!w || (w->mode & 0111) != (now->mode & 0111)) return now->mode;
#endif
    (void)c; return had & 0777 ? had & 07777 : now->mode;
}

// ---- ZIP

static int zip_put(VeinZip *z, const Change *c, const Leaf *l, const char *name, uint32_t mode) {
    char p[6000]; static uint8_t room[1 << 18]; int64_t when = l->time / 1000000000;
    if (l->kind == L_DIR) { snprintf(p, sizeof p, "%s/", name); return vein_zip_begin(z, p, 040000 | mode, (int64_t)time(NULL), 0) && vein_zip_end(z); }
    if (l->kind == L_LINK) { size_t k = link_of(c, l, p, sizeof p); return k && vein_zip_begin(z, name, 0120000 | mode, when, 0) && vein_zip_data(z, (uint8_t *)p, k) && vein_zip_end(z); }
    leaf_path(c, l, p, sizeof p);
    FILE *f = OPEN_READ(p); int ok = f && vein_zip_begin(z, name, 0100000 | mode, when, l->size);
    for (size_t n; ok && (n = fread(room, 1, sizeof room, f));) ok = vein_zip_data(z, room, n);
    if (f) { ok = ok && !ferror(f); fclose(f); }
    return ok && vein_zip_end(z);
}
static int zip_rest(VeinZip *z, const Change *c) {
    for (size_t i = 0; i < c->now->n; i++) if (worth(c, i) && !zip_put(z, c, &c->now->all[i], c->now->all[i].name, c->now->all[i].mode)) return 0;
    return 1;
}
static int zip_whole(FILE *out, Change *c) {
    VeinZip *z = vein_zip_open(out); if (!z) return 0;
    c->odd = 0; for (size_t i = 0; i < c->now->n; i++) c->now->all[i].done = 0;
    int ok = zip_rest(z, c); return vein_zip_close(z) && ok;
}
typedef struct { uint8_t *r; uint64_t at, size; char *name; } Zipped;
static int by_place(const void *a, const void *b) { const Zipped *x = *(Zipped *const *)a, *y = *(Zipped *const *)b; return x->at < y->at ? -1 : x->at > y->at; }
// 1 written, 0 not.
static int zip_renew(FILE *old, FILE *out, Change *c) {
    if (SEEK(old, 0, SEEK_END)) return 0;
    uint64_t whole = (uint64_t)TELL(old); size_t tail = whole > 65557 + 20 ? 65557 + 20 : (size_t)whole;
    uint8_t *end = malloc(tail + 1), *cd = NULL; Zipped *all = NULL, **sorted = NULL; VeinZip *z = NULL; int ok = 0; size_t n = 0; Tree seen = { 0 };
    if (!end || SEEK(old, (int64_t)(whole - tail), SEEK_SET) || fread(end, 1, tail, old) != tail || tail < 22) goto done;
    size_t e = tail - 22; while (!(le_n(end + e, 4) == 0x06054b50 && e + 22 + le_n(end + e + 20, 2) <= tail)) { if (!e) goto done; e--; }
    uint64_t count = le_n(end + e + 10, 2), size = le_n(end + e + 12, 4), start = le_n(end + e + 16, 4), stop = whole - tail + e, shift;
    size_t words = (size_t)le_n(end + e + 20, 2);
    if (e >= 20 && le_n(end + e - 20, 4) == 0x07064b50) {
        uint8_t w[56]; uint64_t at = le_n(end + e - 12, 8);
        // With something in front of the archive, the place it names is not where it lies.
        if (SEEK(old, (int64_t)at, SEEK_SET) || fread(w, 1, 56, old) != 56 || le_n(w, 4) != 0x06064b50) { at = stop - 20 - 56; if (SEEK(old, (int64_t)at, SEEK_SET) || fread(w, 1, 56, old) != 56 || le_n(w, 4) != 0x06064b50) goto done; }
        count = le_n(w + 32, 8); size = le_n(w + 40, 8); start = le_n(w + 48, 8); stop = at;
    }
    if (size > stop || size > 1u << 30 || count > size / 46 || start > stop - size) goto done;
    shift = stop - size - start;
    cd = malloc((size_t)size + 1); all = calloc((size_t)count + 1, sizeof *all); sorted = malloc(((size_t)count + 1) * sizeof *sorted);
    if (!cd || !all || !sorted || SEEK(old, (int64_t)(start + shift), SEEK_SET) || fread(cd, 1, (size_t)size, old) != size) goto done;
    for (size_t i = 0; n < count; n++) {
        if (i + 46 > size || le_n(cd + i, 4) != 0x02014b50) goto done;
        uint8_t *r = cd + i; size_t k = (size_t)le_n(r + 28, 2), x = (size_t)le_n(r + 30, 2), m = (size_t)le_n(r + 32, 2);
        if (i + 46 + k + x + m > size) goto done;
        uint64_t at = le_n(r + 42, 4); uint8_t *xs = r + 46 + k; const uint8_t *nm = r + 46; size_t nn = k;
        for (size_t j = 0; j + 4 <= x; j += 4 + (size_t)le_n(xs + j + 2, 2)) {
            size_t len = (size_t)le_n(xs + j + 2, 2); if (j + 4 + len > x) break;
            if (le_n(xs + j, 2) == 1 && at == 0xffffffff) { size_t s = (le_n(r + 24, 4) == 0xffffffff ? 8u : 0u) + (le_n(r + 20, 4) == 0xffffffff ? 8u : 0u); if (s + 8 <= len) at = le_n(xs + j + 4 + s, 8); }
            if (le_n(xs + j, 2) == 0x7075 && len > 5) { nm = xs + j + 9; nn = len - 5; } // its name in Unicode
        }
        char *s = malloc(nn + 2); if (!s) goto done;
        memcpy(s, nm, nn); s[nn] = 0; if (r[5] == 0) for (char *b = s; *b; b++) if (*b == '\\') *b = '/';
        seen_name(s, s, nn + 1);
        all[n] = (Zipped){ r, at + shift, 0, s }; sorted[n] = &all[n]; tree_add(&seen, s, L_FILE, 0, 0, 0);
        i += 46 + k + x + m;
    }
    if (spelled_odd(c->was, &seen)) { ok = zip_whole(out, c); goto done; }
    if (n) qsort(sorted, n, sizeof *sorted, by_place);
    for (size_t i = 0; i < n; i++) {
        uint8_t h[30]; Zipped *f = sorted[i]; uint64_t next = i + 1 < n ? sorted[i + 1]->at : start + shift;
        if (SEEK(old, (int64_t)f->at, SEEK_SET) || fread(h, 1, 30, old) != 30 || le_n(h, 4) != 0x04034b50) goto done;
        uint64_t packed = le_n(f->r + 20, 4); size_t x = (size_t)le_n(f->r + 30, 2); uint8_t *xs = f->r + 46 + le_n(f->r + 28, 2);
        if (packed == 0xffffffff) for (size_t j = 0; j + 4 <= x; j += 4 + (size_t)le_n(xs + j + 2, 2)) if (le_n(xs + j, 2) == 1) { size_t s = le_n(f->r + 24, 4) == 0xffffffff ? 8 : 0; if (j + 4 + s + 8 <= x) packed = le_n(xs + j + 4 + s, 8); }
        f->size = 30 + le_n(h + 26, 2) + le_n(h + 28, 2) + packed;
        if (f->at + f->size > stop) goto done;
        if (h[6] & 8) {
            // Its sizes stand once more behind the data, in one of four ways.
            uint8_t t[24] = { 0 }; size_t got = SEEK(old, (int64_t)(f->at + f->size), SEEK_SET) ? 0 : fread(t, 1, 24, old), s = 0;
            for (size_t k = 0; k < 4 && !s; k++) {
                size_t b = k < 2 ? 4 : 0; int w = k % 2 ? 8 : 4;
                if (b + 4 + (size_t)w * 2 > got || (b && le_n(t, 4) != 0x08074b50) || le_n(t + b, 4) != le_n(f->r + 16, 4)) continue;
                if (le_n(t + b + 4, w) == packed && le_n(t + b + 4 + w, 4) == (le_n(f->r + 24, 4) == 0xffffffff ? le_n(t + b + 4 + w, 4) : le_n(f->r + 24, 4))) s = b + 4 + (size_t)w * 2;
            }
            if (!s && next > f->at + f->size && next - f->at - f->size <= 24) s = (size_t)(next - f->at - f->size);
            f->size += s;
        }
    }
    if (!(z = vein_zip_open(out))) goto done;
    ok = 1;
    for (uint64_t at = 0, front = n ? sorted[0]->at : 0; ok && at < front;) { uint8_t b[4096]; size_t k = front - at > sizeof b ? sizeof b : (size_t)(front - at); ok = !SEEK(old, (int64_t)at, SEEK_SET) && fread(b, 1, k, old) == k && vein_zip_front(z, b, k); at += k; }
    for (size_t i = 0; ok && i < n; i++) {
        Leaf *a; int v = verdict(c, all[i].name, &a);
        if (v == R_KEEP) ok = vein_zip_as_is(z, all[i].r, old, all[i].at, all[i].size);
        else if (v == R_ANEW) {
            uint32_t mode = mode_for(c, a, all[i].r[5] == 3 ? (uint32_t)(le_n(all[i].r + 38, 4) >> 16) : 0);
            ok = zip_put(z, c, a, a->name, mode);
        }
    }
    ok = ok && zip_rest(z, c);
    vein_zip_words(z, end + e + 22, words);
    ok = vein_zip_close(z) && ok;
done:
    for (size_t i = 0; i < n; i++) free(all[i].name);
    tree_end(&seen); free(end); free(cd); free(all); free(sorted);
    return ok;
}

// ---- TAR

typedef struct { uint64_t at, size; int type; char name[4096], link[4096]; uint8_t h[512]; } Tarred;
static uint64_t tar_num(const uint8_t *p, int n) {
    uint64_t v = 0;
    if (p[0] & 0x80) { for (int i = 1; i < n; i++) v = v << 8 | p[i]; return v; }
    for (int i = 0; i < n && p[i]; i++) if (p[i] >= '0' && p[i] <= '7') v = v * 8 + (uint64_t)(p[i] - '0');
    return v;
}
static int tar_sound(const uint8_t *h) { uint32_t s = 0; int32_t t = 0; for (int i = 0; i < 512; i++) { uint8_t b = i >= 148 && i < 156 ? ' ' : h[i]; s += b; t += (int8_t)b; } uint64_t w = tar_num(h + 148, 8); return w == s || (int64_t)w == t; }
// The next file at `*at`, with the lines that belong to it. 1 found, 0 the end, -1 damaged.
static int tar_next(FILE *f, uint64_t *at, Tarred *t) {
    uint64_t here = *at; char *more = NULL; uint64_t big = 0; int has_big = 0;
    memset(t, 0, offsetof(Tarred, h)); t->at = here;
    for (;;) {
        if (SEEK(f, (int64_t)here, SEEK_SET) || fread(t->h, 1, 512, f) != 512) return here == t->at ? 0 : -1;
        int empty = 1; for (int i = 0; i < 512 && empty; i++) empty = !t->h[i];
        if (empty) return 0;
        if (!tar_sound(t->h)) return -1;
        uint64_t n = tar_num(t->h + 124, 12); int k = t->h[156]; here += 512;
        if (k == 'x' || k == 'L' || k == 'K') {
            if (n > 1 << 22 || !(more = malloc((size_t)n + 1)) || fread(more, 1, (size_t)n, f) != n) { free(more); return -1; }
            more[n] = 0;
            if (k != 'x') snprintf(k == 'L' ? t->name : t->link, 4096, "%s", more);
            else for (char *p = more; p < more + n;) {
                char *v; size_t len = strtoul(p, &v, 10); if (!len || len > (size_t)(more + n - p) || *v != ' ') break;
                char *eq = memchr(v, '=', (size_t)(p + len - v)); if (!eq) break;
                p[len - 1] = 0; *eq = 0; v++;
                if (!strcmp(v, "path") && !t->name[0]) snprintf(t->name, 4096, "%s", eq + 1);
                else if (!strcmp(v, "GNU.sparse.name")) snprintf(t->name, 4096, "%s", eq + 1);
                else if (!strcmp(v, "linkpath")) snprintf(t->link, 4096, "%s", eq + 1);
                else if (!strcmp(v, "size")) { big = strtoull(eq + 1, NULL, 10); has_big = 1; }
                p += len;
            }
            free(more); more = NULL; here += (n + 511) / 512 * 512; continue;
        }
        if (has_big) n = big;
        if (k == '1' || k == '2' || k == '3' || k == '4' || k == '5' || k == '6') n = k == '1' && has_big ? n : 0;
        if (k == 'S') for (uint8_t b[512] = { 0 }, on = t->h[482]; on; on = b[504]) { if (SEEK(f, (int64_t)here, SEEK_SET) || fread(b, 1, 512, f) != 512) return -1; here += 512; }
        here += (n + 511) / 512 * 512;
        t->type = k; t->size = here - t->at; *at = here;
        if (!t->name[0]) {
            char a[101] = { 0 }, b[156] = { 0 }; memcpy(a, t->h, 100); if (!memcmp(t->h + 257, "ustar\0", 6)) memcpy(b, t->h + 345, 155);
            snprintf(t->name, 4096, "%s%s%s", b, *b ? "/" : "", a);
        }
        if (!t->link[0]) { char a[101] = { 0 }; memcpy(a, t->h + 157, 100); snprintf(t->link, 4096, "%s", a); }
        return 1;
    }
}
static int plain_word(const char *s, size_t most) { size_t n = 0; for (; s[n]; n++) if ((uint8_t)s[n] > 126) return 0; return n <= most; }
static void tar_head(uint8_t *h, const char *name, uint32_t mode, uint64_t size, int64_t when, int type, const char *link, const uint8_t *like) {
    memset(h, 0, 512); memcpy(h, name, strlen(name) > 100 ? 100 : strlen(name));
    snprintf((char *)h + 100, 8, "%07o", mode & 07777);
    if (like) { memcpy(h + 108, like + 108, 16); memcpy(h + 265, like + 265, 64); } else { memcpy(h + 108, "0000000", 8); memcpy(h + 116, "0000000", 8); }
    snprintf((char *)h + 124, 12, "%011llo", (unsigned long long)(size < 1ull << 33 ? size : 0)); snprintf((char *)h + 136, 12, "%011llo", (unsigned long long)(when > 0 ? when : 0));
    h[156] = (uint8_t)type; if (link) memcpy(h + 157, link, strlen(link) > 100 ? 100 : strlen(link));
    memcpy(h + 257, "ustar\0" "00", 8);
    uint32_t s = 8 * ' '; for (int i = 0; i < 512; i++) s += i >= 148 && i < 156 ? 0 : h[i];
    snprintf((char *)h + 148, 8, "%06o", s); h[155] = ' ';
}
static size_t pax_line(char *out, size_t room, const char *key, const char *value) {
    size_t body = strlen(key) + strlen(value) + 3, n = body + 1;
    for (;;) { char d[24]; size_t k = (size_t)snprintf(d, sizeof d, "%zu", n); if (k + body == n) break; n = k + body; }
    return n < room ? (size_t)snprintf(out, room, "%zu %s=%s\n", n, key, value) : 0;
}
static int tar_pad(FILE *o, uint64_t n) { static const uint8_t none[512]; size_t k = (size_t)((512 - n % 512) % 512); return !k || fwrite(none, 1, k, o) == k; }
static int tar_put(FILE *o, const Change *c, const Leaf *l, const char *start, uint32_t mode, const uint8_t *like) {
    char name[4200], link[4096] = "", p[6000], x[9000], num[30]; uint8_t h[512]; size_t k = 0;
    static uint8_t room[1 << 18];
    snprintf(name, sizeof name, "%s%s%s", start, l->name, l->kind == L_DIR ? "/" : "");
    if (l->kind == L_LINK && !link_of(c, l, link, sizeof link)) return 0;
    uint64_t size = l->kind == L_FILE ? l->size : 0; int64_t when = l->kind == L_DIR ? (int64_t)time(NULL) : l->time / 1000000000;
    if (!plain_word(name, 100)) k += pax_line(x + k, sizeof x - k, "path", name);
    if (!plain_word(link, 100)) k += pax_line(x + k, sizeof x - k, "linkpath", link);
    if (size >= 1ull << 33) { snprintf(num, sizeof num, "%llu", (unsigned long long)size); k += pax_line(x + k, sizeof x - k, "size", num); }
    if (k) { tar_head(h, "PaxHeader", 0644, k, when, 'x', NULL, NULL); if (fwrite(h, 1, 512, o) != 512 || fwrite(x, 1, k, o) != k || !tar_pad(o, k)) return 0; }
    tar_head(h, name, mode, size, when, l->kind == L_DIR ? '5' : l->kind == L_LINK ? '2' : '0', l->kind == L_LINK ? link : NULL, like);
    if (fwrite(h, 1, 512, o) != 512) return 0;
    if (l->kind != L_FILE) return 1;
    leaf_path(c, l, p, sizeof p); FILE *f = OPEN_READ(p); uint64_t left = size; if (!f) return 0;
    while (left) { size_t n = fread(room, 1, left > sizeof room ? sizeof room : (size_t)left, f); if (!n || fwrite(room, 1, n, o) != n) break; left -= n; }
    fclose(f);
    return !left && tar_pad(o, size); // one that shrank meanwhile is packed again a moment later
}
static int tar_end(FILE *o) { static const uint8_t none[512]; for (int i = 0; i < 2 || TELL(o) % 10240; i++) if (fwrite(none, 1, 512, o) != 512) return 0; return fflush(o) == 0; }
static int tar_rest(FILE *o, const Change *c, const char *start, const uint8_t *like) {
    for (size_t i = 0; i < c->now->n; i++) if (worth(c, i) && !tar_put(o, c, &c->now->all[i], start, c->now->all[i].mode, like)) return 0;
    return 1;
}
static int tar_renew(FILE *old, FILE *out, Change *c) {
    Tarred *t = malloc(sizeof *t); uint64_t at = 0; int r, ok = 0, first = 1; Tree seen = { 0 }; uint8_t like[512]; const char *start = "", *dot = "./"; char name[4096];
    if (!t) return 0;
    while ((r = tar_next(old, &at, t)) == 1) {
        if (t->type == 'g') continue;
        if (first) { memcpy(like, t->h, 512); first = 0; if (!strncmp(t->name, "./", 2)) start = dot; }
        seen_name(t->name, name, sizeof name); tree_add(&seen, name, L_FILE, 0, 0, 0);
    }
    if (r < 0) goto done;
    if (spelled_odd(c->was, &seen)) { c->odd = 1; ok = tar_rest(out, c, "", first ? NULL : like) && tar_end(out); goto done; }
    ok = 1;
    for (at = 0; ok && tar_next(old, &at, t) == 1;) {
        Leaf *a = NULL; int v = R_KEEP;
        if (t->type != 'g') { seen_name(t->name, name, sizeof name); v = verdict(c, name, &a); }
        if (v == R_KEEP && t->type == '1') {
            // The same file under a second name. Once the first is gone or differs, it stands for itself.
            char to[4096]; seen_name(t->link, to, sizeof to); Leaf *w = tree_find(c->was, to), *n = tree_find(c->now, to);
            if (w && !(n && leaf_same(w, n)) && (a = tree_find(c->now, name))) v = R_ANEW;
        }
        if (v == R_KEEP) {
            uint8_t b[16384]; uint64_t left = t->size; ok = !SEEK(old, (int64_t)t->at, SEEK_SET);
            while (ok && left) { size_t n = fread(b, 1, left > sizeof b ? sizeof b : (size_t)left, old); ok = n && fwrite(b, 1, n, out) == n; left -= n; }
        } else if (v == R_ANEW) {
            uint32_t mode = mode_for(c, a, (uint32_t)tar_num(t->h + 100, 8));
            ok = tar_put(out, c, a, start, mode, t->h);
        }
    }
    ok = ok && tar_rest(out, c, start, first ? NULL : like) && tar_end(out);
done:
    tree_end(&seen); free(t);
    return ok;
}
