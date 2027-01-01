// Keeps archives that are open as folders in step with those folders. Part of brain.c.
//
// One thread looks at every unpacked folder. Once something in it changed and then stayed put for a moment, the
// archive is written again beside the old one, checked, and put in its place. ZIP and TAR are written here; the
// system's `tar` turns the others into a TAR first and back afterwards, in the same cage that unpacked them.
#ifdef __APPLE__
#include <copyfile.h>
#endif

enum { K_ZIP = 1, K_TAR, K_7Z, K_ISO, K_ALONE, K_OTHER };
enum { T_SAVED = 1, T_ELSEWHERE, T_FAILED, T_LOCKED, T_FIXED }; // what Vein is told
typedef struct Keep {
    struct Keep *next; volatile int moved; char from[4096], moved_to[4096], dir[4096], why[200], squeeze[12];
    int kind, locked, told, warned, kept; Tree was; uint64_t mark, seen, failed, size; int64_t time, due;
} Keep;
typedef struct Word { struct Word *next; int what; char text[1]; } Word;
static Keep *g_keeps; static Word *g_words, *g_words_last;
static Lock g_keep_lock; static int g_keeping; static volatile int g_flush, g_keep_stop, g_left;
static char g_keep_at[3000];

#ifdef _WIN32
static int64_t ticks(void) { return (int64_t)GetTickCount64(); }
#else
static int64_t ticks(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }
#endif
static int facts(const char *p, uint64_t *size, int64_t *time) {
#ifdef _WIN32
    WIN32_FILE_ATTRIBUTE_DATA d; wchar_t *w = to_wide(p); int ok = w && GetFileAttributesExW(w, GetFileExInfoStandard, &d); free(w);
    if (!ok) return 0;
    *size = ((uint64_t)d.nFileSizeHigh << 32) | d.nFileSizeLow; *time = (int64_t)((uint64_t)d.ftLastWriteTime.dwHighDateTime << 32 | d.ftLastWriteTime.dwLowDateTime);
#else
    struct stat s; if (stat(p, &s)) return 0;
    *size = (uint64_t)s.st_size;
#ifdef __APPLE__
    *time = (int64_t)s.st_mtimespec.tv_sec * 1000000000 + s.st_mtimespec.tv_nsec;
#else
    *time = (int64_t)s.st_mtim.tv_sec * 1000000000 + s.st_mtim.tv_nsec;
#endif
#endif
    return 1;
}
static FILE *open_new(const char *p) {
#ifdef _WIN32
    return open_file(p, L"w+b");
#else
    return fopen(p, "w+b");
#endif
}
static int copy_plain(const char *a, const char *b) {
    FILE *f = OPEN_READ(a), *o = f ? open_new(b) : NULL; static uint8_t room[1 << 18]; int ok = f && o;
    for (size_t n; ok && (n = fread(room, 1, sizeof room, f));) ok = fwrite(room, 1, n, o) == n;
    if (f) { ok = ok && !ferror(f); fclose(f); }
    if (o && fclose(o)) ok = 0;
    if (!ok && o) drop_file(b);
    return ok;
}
// Puts `made` where the archive is, and lets it look like the one that was there.
static int take_place(const char *made, const char *at) {
#ifdef _WIN32
    wchar_t *a = to_wide(at), *m = to_wide(made);
    int ok = a && m && (ReplaceFileW(a, m, NULL, REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS, NULL, NULL) || (GetFileAttributesW(a) == INVALID_FILE_ATTRIBUTES && MoveFileExW(m, a, 0)));
    free(a); free(m); return ok;
#else
    struct stat s; if (!stat(at, &s)) chmod(made, s.st_mode & 07777);
#ifdef __APPLE__
    copyfile(at, made, NULL, COPYFILE_XATTR | COPYFILE_ACL);
#endif
    return !rename(made, at);
#endif
}

static void tell(Keep *k, int what, const char *why) {
    size_t n = strlen(k->dir) + strlen(k->from) + strlen(why) + 4 + 3100; Word *w = malloc(sizeof *w + n); if (!w) return;
    char kept[3100] = ""; if (k->kept == 1 && what < T_FAILED) { snprintf(kept, sizeof kept, "%s", g_keep_at); k->kept = 2; }
    w->next = NULL; w->what = what; snprintf(w->text, n, "%s\n%s\n%s\n%s", k->dir, k->from, why, kept);
    lock_on(&g_keep_lock); if (g_words_last) g_words_last->next = w; else g_words = w; g_words_last = w; lock_off(&g_keep_lock);
}

static int kind_of_pack(const char *p, char *squeeze) {
    uint8_t b[512] = { 0 }, d[6] = { 0 }; FILE *f = OPEN_READ(p); if (!f) return K_OTHER;
    size_t n = fread(b, 1, 512, f); int iso = !SEEK(f, 32769, SEEK_SET) && fread(d, 1, 5, f) == 5 && !memcmp(d, "CD001", 5); fclose(f);
    if (iso) return K_ISO;
    if (!memcmp(b, "7z\xBC\xAF\x27\x1C", 6)) return K_7Z;
    if (!memcmp(b, "Rar!", 4) || !memcmp(b, "MSCF", 4) || !memcmp(b + 2, "-lh", 3) || !memcmp(b + 2, "-lz", 3) || !memcmp(b, "xar!", 4) || !memcmp(b, "07070", 5)) return K_OTHER;
    const char *s = !memcmp(b, "\x1F\x8B", 2) ? "--gzip" : !memcmp(b, "BZh", 3) ? "--bzip2" : !memcmp(b, "\xFD" "7zXZ", 5) ? "--xz" : !memcmp(b, "\x28\xB5\x2F\xFD", 4) ? "--zstd" : !memcmp(b, "\x5D\0\0", 3) ? "--lzma" : "";
    strcpy(squeeze, s);
    if (*s) return K_TAR;
    if (n == 512 && tar_sound(b)) return K_TAR;
    return K_ZIP; // also one with a program in front
}
// The start of a disc image that computers start from. Written anew it would no longer do that.
static int starts_up(const char *p, char *name) {
    FILE *f = OPEN_READ(p); uint8_t b[2048]; int yes = 0; *name = 0;
    for (int i = 16; f && i < 48 && !SEEK(f, (int64_t)i * 2048, SEEK_SET) && fread(b, 1, 2048, f) == 2048 && !memcmp(b + 1, "CD001", 5) && b[0] != 255; i++) {
        if (b[0] == 0) yes = 1;
        if (b[0] == 1 && !*name) { memcpy(name, b + 40, 32); name[32] = 0; for (int k = 31; k >= 0 && name[k] == ' '; k--) name[k] = 0; }
    }
    if (f) fclose(f);
    for (char *c = name; *c; c++) if (!((*c >= '0' && *c <= '9') || (*c >= 'A' && *c <= 'Z') || (*c >= 'a' && *c <= 'z') || *c == '_' || *c == '-' || *c == '.')) *c = '_';
    return yes;
}

static int tar_does(const char *const *words, const char *dir) {
    Proc p = run_caged(words, dir); int code = 1;
    while (p && !over(p, &code)) { if (g_keep_stop) { end_run(p); return 0; } nap(20); }
#ifdef _WIN32
    if (p) CloseHandle(p);
#endif
    return p && code == 0;
}
// Writes the archive anew as `made`. Answers what went wrong, or NULL.
static const char *write_pack(Keep *k, int kind, Tree *now, const char *made) {
    Change c = { .dir = k->dir, .was = &k->was, .now = now };
    const char *bad = "It could not be written. The disk may be full.";
    uint64_t inside = 0; for (size_t i = 0; i < now->n; i++) inside += now->all[i].size;
    if (room_at(k->dir) < inside / 4 * (kind == K_ZIP ? 1 : 5) + 268435456ull) return "There is too little free space on this disk.";
    FILE *old = NULL, *out = NULL; int ok;
    if (kind == K_ZIP || kind == K_OTHER) {
        old = kind == K_ZIP ? OPEN_READ(k->from) : NULL; out = open_new(made);
        ok = out && (kind == K_ZIP ? old && zip_renew(old, out, &c) : zip_whole(out, &c));
        if (old) fclose(old);
        if (out && fclose(out)) ok = 0;
        return ok ? NULL : bad;
    }
    char work[4200], a[4300], b[4300], z[4300], name[40], opt[200], at[4300];
    snprintf(work, sizeof work, "%s", k->dir); strcpy(strrchr(work, SEP[0]), SEP "work"); drop_tree(work);
    if (!make_low_dir(work)) return bad;
    snprintf(a, sizeof a, "%s" SEP "old.tar", work); snprintf(b, sizeof b, "%s" SEP "new.tar", work); snprintf(z, sizeof z, "%s" SEP "done", work);
    snprintf(at, sizeof at, "@%s", k->from);
    // Not every `tar` takes a name with an accent, so such an archive is read from a copy.
    if (!plain_word(k->from, 4000) && kind != K_ALONE) { snprintf(at, sizeof at, "@%s" SEP "was", work); if (!copy_plain(k->from, at + 1)) { drop_tree(work); return bad; } }
    if (kind == K_ALONE) {
        size_t only = 0; int files = 0; for (size_t i = 0; i < now->n; i++) { files++; only = i; }
        if (files != 1 || now->all[only].kind != L_FILE) { drop_tree(work); return "An archive of this kind holds a single file. Compress the folder instead."; }
        leaf_path(&c, &now->all[only], a, sizeof a); ok = copy_plain(a, b);
    } else {
        int raw = kind == K_TAR && !k->squeeze[0];
        const char *open[] = { "-c", "--format", "pax", "-f", a, at, NULL };
        ok = (raw || tar_does(open, work)) && (old = OPEN_READ(raw ? k->from : a)) && (out = open_new(raw ? z : b)) && tar_renew(old, out, &c);
        if (old) fclose(old);
        if (out && fclose(out)) ok = 0;
        if (!raw) drop_file(a);
        if (raw) goto made;
    }
    if (kind == K_TAR || kind == K_ALONE) {
        const char *shut[] = { "-c", "--format", "raw", k->squeeze, "-f", z, "-C", work, "new.tar", NULL }; ok = ok && tar_does(shut, work);
    } else {
        starts_up(k->from, name); snprintf(opt, sizeof opt, "iso9660:iso-level=3%s%s", *name ? ",iso9660:volume-id=" : "", name); snprintf(at, sizeof at, "@%s", b);
        const char *seven[] = { "-c", "--format", "7zip", "-f", z, at, NULL }, *disc[] = { "-c", "--format", "iso9660", "--options", opt, "-f", z, at, NULL };
        ok = ok && tar_does(kind == K_7Z ? seven : disc, work);
    }
made:;
    // It counts only when it can be read again from end to end.
    const char *look[] = { "-t", "-f", z, NULL };
    if (ok && kind != K_ALONE) ok = tar_does(look, work);
    ok = ok && size_of(z) && copy_plain(z, made);
    drop_tree(work);
    return ok ? NULL : bad;
}

static void free_spot(const char *from, const char *ext, char *out, size_t n) {
    char stem[4096]; snprintf(stem, sizeof stem, "%s", from); char *dot = strrchr(stem, '.'), *leaf = strrchr(stem, SEP[0]);
    if (dot && (!leaf || dot > leaf + 1)) *dot = 0; else dot = NULL;
    for (int i = 1; i < 1000; i++) {
        if (i == 1) snprintf(out, n, "%s%s", stem, ext); else snprintf(out, n, "%s (%d)%s", stem, i, ext);
        if (!is_there(out)) return;
    }
}
static void save_keep(Keep *k, Tree *now, uint64_t mark) {
    uint64_t size; int64_t when; int kind = k->kind, apart = 0; char to[4200], made[4400], why[200] = ""; const char *bad = NULL, *leaf = strrchr(k->from, SEP[0]);
    leaf = leaf ? leaf + 1 : k->from;
    if (k->locked) { k->failed = mark; if (!k->told) { k->told = 1; tell(k, T_LOCKED, k->why); } return; }
    snprintf(to, sizeof to, "%s", k->from);
    if (!facts(k->from, &size, &when)) bad = "The archive is no longer where it was.";
    else if (kind == K_OTHER) { free_spot(k->from, ".zip", to, sizeof to); apart = 1; snprintf(why, sizeof why, "kind"); }
    else if (size != k->size || when != k->time) { const char *e = strrchr(leaf, '.'); free_spot(k->from, e ? e : "", to, sizeof to); apart = 1; snprintf(why, sizeof why, "changed"); }
    if (!bad) {
        char *cut = strrchr(to, SEP[0]); snprintf(made, sizeof made, "%.*s.%s.vein", (int)(cut ? cut + 1 - to : 0), to, cut ? cut + 1 : to);
        bad = write_pack(k, kind, now, made);
        // The one that was there when Vein opened it stays, so this can be taken back.
        if (!bad && !apart && !k->kept && g_keep_at[0]) {
            char *e = strrchr(g_keep_at, SEP[0]);
            snprintf(e + 1, sizeof g_keep_at - (size_t)(e + 1 - g_keep_at), "%lld%09d.kept", (long long)time(NULL), (int)(ticks() % 1000000000)); *e = 0; make_dir(g_keep_at); *e = SEP[0];
            if (copy_plain(k->from, g_keep_at)) k->kept = 1; else bad = "The version before could not be put aside.";
        }
        if (!bad && k->moved) bad = "The archive was moved just now.";
        if (!bad && !(apart ? move_file(made, to) : take_place(made, to))) bad = "Another program has it open, or it may not be changed.";
        if (bad) drop_file(made);
    }
    if (bad) { k->failed = mark; g_left = 1; if (k->warned == 0 || g_flush) { k->warned = 1; tell(k, T_FAILED, bad); } k->due = ticks() + 15000; return; }
    if (apart) { snprintf(k->from, sizeof k->from, "%s", to); k->kind = kind_of_pack(to, k->squeeze); }
    facts(k->from, &k->size, &k->time);
    tree_end(&k->was); k->was = *now; memset(now, 0, sizeof *now); for (size_t i = 0; i < k->was.n; i++) k->was.all[i].done = 0;
    k->mark = mark; k->failed = 0; k->warned = 0;
    tell(k, apart ? T_ELSEWHERE : T_SAVED, why);
}
THREAD keep_work(void *arg) {
    (void)arg;
    while (!g_keep_stop) {
        int all = g_flush == 1, dirty = 0; g_left = 0;
        for (Keep *k = g_keeps; k && !g_keep_stop; k = k->next) {
            if (k->moved) { lock_on(&g_keep_lock); strcpy(k->from, k->moved_to); k->moved = 0; lock_off(&g_keep_lock); k->failed = 0; k->due = 0; }
            int64_t t = ticks(); if (!all && t < k->due) continue;
            Tree now = tree_of(k->dir); uint64_t m = tree_mark(&now); int64_t took = ticks() - t;
            k->due = ticks() + (took * 15 < 700 ? 700 : took * 15 > 30000 ? 30000 : took * 15);
            // A folder that could not be read to the end says nothing about what is gone.
            if (!now.bad && m != k->mark) {
                if ((m == k->seen || all) && !(k->locked && k->failed == m)) { save_keep(k, &now, m); dirty = 1; }
                k->seen = m;
            } else if (now.bad && !is_there(k->dir)) k->due = ticks() + 30000;
            tree_end(&now);
        }
        // An archive inside another one changes that one, so it goes around again until nothing moves.
        if (all && (!dirty || g_left)) g_flush = g_left ? 3 : 2;
        for (int i = 0; i < 10 && !g_keep_stop && g_flush != 1; i++) nap(20);
    }
    g_keeping = 0;
    return 0;
}
static void keep_start(const char *from, const char *dir, int damaged) {
    Keep *k = calloc(1, sizeof *k); char name[40]; if (!k) return;
    snprintf(k->from, sizeof k->from, "%s", from); snprintf(k->dir, sizeof k->dir, "%s", dir);
    k->was = tree_of(dir); k->mark = k->seen = tree_mark(&k->was); facts(from, &k->size, &k->time); k->kind = kind_of_pack(from, k->squeeze);
    if (k->was.bad || damaged) { k->locked = 1; strcpy(k->why, "Part of this archive could not be read, so Vein leaves it as it is."); }
    else if (k->kind == K_ISO && starts_up(from, name)) { k->locked = 1; strcpy(k->why, "Computers start from this disc image, and it would stop working if it were written again."); }
    lock_on(&g_lock); // starts one thread, whoever comes first
    if (!g_keeping) { lock_init(&g_keep_lock); g_keeping = 1; g_keep_stop = 0; k->next = NULL; g_keeps = k; if (!thread_go(keep_work, NULL)) g_keeping = 0; }
    else { Keep *l = g_keeps; while (l->next) l = l->next; l->next = k; }
    lock_off(&g_lock);
    if (k->locked) tell(k, T_FIXED, k->why);
}
static void keep_end(void) { g_keep_stop = 1; for (int t = 0; t < 100 && g_keeping; t++) nap(20); }

// Where versions from before a change are put.
void vein_keep_place(const uint8_t *dir, size_t n) { if (n && n < 2800) snprintf(g_keep_at, sizeof g_keep_at, "%.*s" SEP "x", (int)n, (const char *)dir); }
// A lone file that Vein unpacked by itself.
void vein_keep_alone(const uint8_t *from, size_t n, const uint8_t *dir, size_t m) {
    char *f = copy_n(from, n), *d = copy_n(dir, m);
    if (f && d && n < 4000 && m < 4000) { keep_start(f, d, 0); for (Keep *k = g_keeps; k; k = k->next) if (!strcmp(k->dir, d)) k->kind = K_ALONE; }
    free(f); free(d);
}
// The archive of `dir` lies somewhere else now.
void vein_keep_moved(const uint8_t *dir, size_t n, const uint8_t *to, size_t m) {
    if (m >= 4000) return;
    for (Keep *k = g_keeps; k; k = k->next) if (strlen(k->dir) == n && !memcmp(k->dir, dir, n)) { lock_on(&g_keep_lock); memcpy(k->moved_to, to, m); k->moved_to[m] = 0; k->moved = 1; lock_off(&g_keep_lock); }
}
// What happened since the last call: 1 saved, 2 saved as another file, 3 not saved, 4 never will be, 5 the
// same before anything changed; 0 nothing. `out` gets
// four lines: the folder, the archive, why, and where the version before lies.
int32_t vein_keep_told(uint8_t *out, size_t cap, uint64_t *len) {
    *len = 0; if (!g_keeping) return 0;
    lock_on(&g_keep_lock); Word *w = g_words; if (w) { g_words = w->next; if (!g_words) g_words_last = NULL; } lock_off(&g_keep_lock);
    if (!w) return 0;
    size_t n = strlen(w->text); int what = w->what; if (n > cap) n = cap;
    memcpy(out, w->text, n); *len = n; free(w); return what;
}
// 1 asks for everything to be saved now. Answers 1 while that goes on, 2 once all is saved, 3 when something could not be.
int32_t vein_keep_flush(uint32_t go) { if (!g_keeping) return 2; if (go) g_flush = 1; return g_flush ? g_flush : 2; }
