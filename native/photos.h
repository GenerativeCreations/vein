// Opens the library of Apple's Photos as folders of pictures, one a year. Part of brain.c, on a Mac only.
//
// The library itself is only ever read. Each picture is cloned into Vein's own folder: a clone takes no room on the
// disk, and whatever happens to it leaves the original alone. What the person hid or threw away in Photos stays out.
#include <copyfile.h>
#include <sqlite3.h>
#include <sys/clonefile.h>
#include <sys/time.h>

enum { PH_DENIED = 11, PH_OTHER_DISK = 12, PH_UNKNOWN = 13, PH_SOME_AWAY = 14 }; // after the P_ states
#define PH_EPOCH 978307200.0 // Photos counts from 2001

static int is_photos(const char *p) { const char *e = strrchr(p, '.'); return e && !strcasecmp(e, ".photoslibrary"); }

// The name from the camera, with the ending of the file that is shown.
static void photo_name(const char *said, const char *file, char *out, size_t cap) {
    const char *end = strrchr(file, '.'); if (!end) end = "";
    if (!said || !*said) { const char *s = strrchr(file, '/'); said = s ? s + 1 : file; }
    const char *dot = strrchr(said, '.'); int stem = (int)(dot && dot != said ? dot - said : (long)strlen(said));
    if (stem > 180) { stem = 180; while (stem > 0 && ((uint8_t)said[stem] & 0xC0) == 0x80) stem--; }
    snprintf(out, cap, "%.*s%s", stem, said, dot && !strcasecmp(dot, end) ? dot : end);
    for (char *c = out; *c; c++) if (*c == '/' || (uint8_t)*c < 32) *c = '_';
    if (out[0] == '.') out[0] = '_';
}

// The file that shows a picture as Photos does: with its edits, or as it was taken, or the small copy kept here of one
// that is only in iCloud. 1 found, 2 found small, 0 not on this Mac.
static int photo_file(const char *lib, const char *uuid, const char *dir, const char *file, char *out, size_t cap) {
    static const char *edited[] = { "_1_201_a.heic", "_1_201_a.jpeg", "_2_0_a.mov", NULL };
    static const char *small[] = { "derivatives/%c/%s_1_102_o.jpeg", "derivatives/%c/%s_1_105_c.jpeg", "derivatives/masters/%c/%s_4_5005_c.jpeg", NULL };
    for (int i = 0; edited[i]; i++) { snprintf(out, cap, "%s/resources/renders/%c/%s%s", lib, uuid[0], uuid, edited[i]); if (!access(out, R_OK)) return 1; }
    snprintf(out, cap, "%s/originals/%s/%s", lib, dir, file); if (!access(out, R_OK)) return 1;
    for (int i = 0; small[i]; i++) {
        char rest[200]; snprintf(rest, sizeof rest, small[i], uuid[0], uuid);
        snprintf(out, cap, "%s/resources/%s", lib, rest); if (!access(out, R_OK)) return 2;
    }
    return 0;
}

static int photos_fill(Pack *k, sqlite3 *db, int *away) {
    sqlite3_stmt *q = NULL;
    if (sqlite3_prepare_v2(db, "SELECT a.ZUUID, a.ZDIRECTORY, a.ZFILENAME, a.ZDATECREATED, x.ZORIGINALFILENAME FROM ZASSET a "
        "LEFT JOIN ZADDITIONALASSETATTRIBUTES x ON x.Z_PK = a.ZADDITIONALATTRIBUTES "
        "WHERE a.ZTRASHEDSTATE = 0 AND a.ZHIDDEN = 0 AND a.ZVISIBILITYSTATE = 0 ORDER BY a.ZDATECREATED", -1, &q, NULL) != SQLITE_OK) return PH_UNKNOWN;
    int state = P_DONE, last = -1, got; double years[3000] = { 0 };
    while ((got = sqlite3_step(q)) == SQLITE_ROW && !k->stop) {
        const char *uuid = (const char *)sqlite3_column_text(q, 0), *dir = (const char *)sqlite3_column_text(q, 1), *file = (const char *)sqlite3_column_text(q, 2);
        // One letter is a folder of this library. Longer ones are albums that others share, which Photos lists apart.
        if (!uuid || !dir || !file || strlen(dir) != 1 || *dir == '.' || strchr(file, '/') || strchr(uuid, '/') || strlen(uuid) > 60) continue;
        char from[4600], name[600], year[4200], to[5000];
        int how = photo_file(k->from, uuid, dir, file, from, sizeof from);
        if (how != 1) ++*away;
        if (!how) continue;
        int dated = sqlite3_column_type(q, 3) != SQLITE_NULL; double at = sqlite3_column_double(q, 3) + PH_EPOCH;
        time_t t = (time_t)at; struct tm d; int y = dated && localtime_r(&t, &d) ? d.tm_year + 1900 : 0;
        if (y < 1 || y >= 3000) y = 0;
        if (y) snprintf(year, sizeof year, "%s/%04d", k->dir, y); else snprintf(year, sizeof year, "%s/No date", k->dir);
        if (y != last) { mkdir(year, 0700); last = y; }
        if (at > years[y]) years[y] = at;
        photo_name((const char *)sqlite3_column_text(q, 4), from, name, sizeof name);
        snprintf(to, sizeof to, "%s/%s", year, name);
        int bad = clonefile(from, to, CLONE_NOFOLLOW) ? errno : 0;
        if (bad == EEXIST) { // cameras start counting again
            const char *dot = strrchr(name, '.'); int stem = (int)(dot ? dot - name : (long)strlen(name));
            snprintf(to, sizeof to, "%s/%.*s %.8s%s", year, stem, name, uuid, dot ? dot : ""); bad = clonefile(from, to, CLONE_NOFOLLOW) ? errno : 0;
        }
        if (bad == EXDEV || bad == ENOTSUP) { state = PH_OTHER_DISK; break; }
        if (bad == ENOSPC) { state = P_FULL; break; }
        if (bad) { ++*away; continue; }
        if (y) { struct timeval v[2] = { { t, 0 }, { t, 0 } }; utimes(to, v); }
        k->files++;
    }
    if (got != SQLITE_ROW && got != SQLITE_DONE) state = PH_UNKNOWN;
    sqlite3_finalize(q);
    // The newest year comes first when the newest picture does.
    for (int y = 1; y < 3000; y++) if (years[y] > 0) {
        char year[4200]; snprintf(year, sizeof year, "%s/%04d", k->dir, y); struct timeval v[2] = { { (time_t)years[y], 0 }, { (time_t)years[y], 0 } }; utimes(year, v);
    }
    char none[4200]; snprintf(none, sizeof none, "%s/No date", k->dir); struct timeval v[2] = { { 0, 0 }, { 0, 0 } }; utimes(none, v);
    return state;
}

// Reads from a copy of the library's list, for even reading would write beside the real one.
static int photos_open(Pack *k) {
    char at[4300], log[4310], db[4300], wal[4310]; sqlite3 *h = NULL; int state = PH_UNKNOWN, away = 0;
    snprintf(at, sizeof at, "%s/database/Photos.sqlite", k->from); snprintf(log, sizeof log, "%s-wal", at);
    snprintf(db, sizeof db, "%s.list", k->dir); snprintf(wal, sizeof wal, "%s-wal", db);
    // This is where macOS asks the person, and waits for the answer.
    int f = open(at, O_RDONLY | O_CLOEXEC);
    if (f < 0) return errno == EPERM || errno == EACCES ? PH_DENIED : PH_UNKNOWN;
    close(f);
    // Photos may be writing at this very moment. Then the copy makes no sense, and a second one will.
    for (int turn = 0; turn < 8 && state == PH_UNKNOWN && !k->stop; turn++) {
        if (turn) { drop_tree(k->dir); mkdir(k->dir, 0700); nap(300); }
        unlink(db); unlink(wal); k->files = 0; away = 0;
        uint64_t size[4] = { 0 }; int64_t time[4] = { 0 };
        facts(at, &size[0], &time[0]); facts(log, &size[1], &time[1]);
        if (copyfile(log, wal, NULL, COPYFILE_DATA) && errno != ENOENT) continue;
        if (copyfile(at, db, NULL, COPYFILE_DATA)) continue;
        facts(at, &size[2], &time[2]); facts(log, &size[3], &time[3]);
        if (size[0] != size[2] || size[1] != size[3] || time[0] != time[2] || time[1] != time[3]) continue;
        if (sqlite3_open_v2(db, &h, SQLITE_OPEN_READWRITE, NULL) == SQLITE_OK) state = photos_fill(k, h, &away);
        sqlite3_close(h); h = NULL;
    }
    char shm[4310]; snprintf(shm, sizeof shm, "%s-shm", db); unlink(db); unlink(wal); unlink(shm);
    if (state == P_DONE && away) state = PH_SOME_AWAY;
    return state;
}
