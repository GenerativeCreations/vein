#define _GNU_SOURCE
// Systems without native panes. Folders, text and pictures still work; the rest reports "not here".
#include <stddef.h>
#include <stdint.h>
#include <time.h>
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

int32_t vein_ready(uint64_t host) { (void)host; return 0; }

// Disks someone plugged in or connected, as the system lists what is mounted.
static int a_guest(const char *at) { return !strncmp(at, "/media/", 7) || !strncmp(at, "/run/media/", 11) || !strncmp(at, "/mnt/", 5); }
static void plain(char *s) { // the list writes a space in a name as \040
    char *to = s;
    for (; *s; s++) {
        if (s[0] == '\\' && s[1] >= '0' && s[1] <= '3' && s[2] >= '0' && s[2] <= '7' && s[3] >= '0' && s[3] <= '7') { *to++ = (char)((s[1] - '0') * 64 + (s[2] - '0') * 8 + (s[3] - '0')); s += 3; }
        else *to++ = *s;
    }
    *to = 0;
}

uint64_t vein_disks(void) {
    FILE *f = fopen("/proc/self/mounts", "r");
    if (!f) return 0;
    uint64_t sum = 1469598103934665603u; char row[4096], from[2048], at[2048];
    while (fgets(row, sizeof row, f)) if (sscanf(row, "%2047s %2047s", from, at) == 2 && a_guest(at)) for (char *c = at; ; c++) { sum = (sum ^ (unsigned char)*c) * 1099511628211u; if (!*c) break; }
    fclose(f);
    return sum;
}

uint64_t vein_places(uint8_t *out, size_t cap) {
    const char *home = getenv("HOME");
    char host[256] = "Computer";
    if (!home) home = "/";
    if (gethostname(host, sizeof host - 1) || !host[0] || strchr(host, '|')) strcpy(host, "Computer");
    int n = snprintf((char *)out, cap,
        "house|Home|%s\nfolder|Desktop|%s/Desktop|desktop\nfolder|Documents|%s/Documents|documents\n"
        "folder|Downloads|%s/Downloads|downloads\nfolder|Pictures|%s/Pictures|pictures\nfolder|Music|%s/Music|music\n"
        "folder|Videos|%s/Videos|movies\ndrive|%s|/|%s\ntrash|Trash|%s/.local/share/Trash/files\nconfig|Settings|%s/.config/vein/settings.txt\n",
        home, home, home, home, home, home, home, host, access("/sys/class/power_supply/BAT0", F_OK) && access("/sys/class/power_supply/BAT1", F_OK) ? "computer" : "laptop", home, home);
    if (n < 0 || (size_t)n >= cap) return 0;
    size_t len = (size_t)n;
    FILE *f = fopen("/proc/self/mounts", "r");
    if (!f) return len;
    char row[4096], from[2048], at[2048], kind[128];
    while (fgets(row, sizeof row, f)) {
        if (sscanf(row, "%2047s %2047s %127s", from, at, kind) != 3 || !a_guest(at)) continue;
        plain(at);
        const char *name = strrchr(at, '/') + 1;
        if (!*name || strpbrk(at, "|\n")) continue;
        const char *look = !strncmp(kind, "nfs", 3) || !strcmp(kind, "cifs") || !strncmp(kind, "smb", 3) || !strcmp(kind, "fuse.sshfs") ? "net" : !strcmp(kind, "iso9660") || !strcmp(kind, "udf") ? "disc" : "usb";
        int k = snprintf((char *)out + len, cap - len, "drive|%s|%s|%s\n", name, at, look);
        if (k < 0 || (size_t)k >= cap - len) break;
        len += (size_t)k;
    }
    fclose(f);
    return len;
}
void vein_eject(const uint8_t *p, size_t n) { (void)p; (void)n; }
int32_t vein_ejected(void) { return 3; }
void vein_shared_ask(void) {}
int32_t vein_shared(uint8_t *out, size_t cap, uint64_t *len) { (void)out; (void)cap; *len = 0; return 0; }

// The freedesktop trash folder. A name already in there gets a number.
int32_t vein_untrash(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_trash(const uint8_t *p, size_t n, uint8_t *out, size_t cap, uint64_t *len) {
    *len = 0;
    const char *home = getenv("HOME");
    char from[4096], to[8400];
    if (!home || n == 0 || n >= sizeof from) return 0;
    memcpy(from, p, n); from[n] = 0;
    const char *leaf = strrchr(from, '/');
    leaf = leaf ? leaf + 1 : from;
    snprintf(to, sizeof to, "%s/.local", home); mkdir(to, 0700);
    snprintf(to, sizeof to, "%s/.local/share", home); mkdir(to, 0700);
    snprintf(to, sizeof to, "%s/.local/share/Trash", home); mkdir(to, 0700);
    snprintf(to, sizeof to, "%s/.local/share/Trash/files", home); mkdir(to, 0700);
    for (int i = 0; i < 1000; i++) {
        if (i) snprintf(to, sizeof to, "%s/.local/share/Trash/files/%s.%d", home, leaf, i);
        else snprintf(to, sizeof to, "%s/.local/share/Trash/files/%s", home, leaf);
        if (access(to, F_OK) != 0) {
            size_t k = strlen(to);
            if (rename(from, to) != 0) return errno == EXDEV ? 2 : 0;
            if (k <= cap) { memcpy(out, to, k); *len = k; }
            return 1;
        }
    }
    return 0;
}
int32_t vein_open(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
// No date for arriving here, so when this copy was made; 0 on disks that do not keep that either.
int64_t vein_added(const uint8_t *p, size_t n) {
    char path[4096]; struct statx s;
    if (n >= sizeof path) return 0;
    memcpy(path, p, n); path[n] = 0;
    if (statx(AT_FDCWD, path, AT_SYMLINK_NOFOLLOW, STATX_BTIME, &s) || !(s.stx_mask & STATX_BTIME)) return 0;
    return (int64_t)s.stx_btime.tv_sec * 1000000000 + s.stx_btime.tv_nsec;
}
int32_t vein_is_away(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_reveal(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_properties(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }

// Copy and paste stay inside the app here.
static uint8_t *clip; static size_t clip_len; static uint32_t clip_cut;
int32_t vein_clip_put(const uint8_t *p, size_t n, uint32_t cut) {
    uint8_t *next = malloc(n ? n : 1);
    if (!next) return 0;
    if (n) memcpy(next, p, n);
    free(clip); clip = next; clip_len = n; clip_cut = cut;
    return 1;
}
uint64_t vein_clip_get(uint8_t *out, size_t cap, uint32_t *cut) {
    if (clip_len > cap) return 0;
    if (clip_len) memcpy(out, clip, clip_len);
    *cut = clip_cut;
    return clip_len;
}

int32_t vein_session_open(uint64_t id, uint32_t kind, const uint8_t *p, size_t n) { (void)id; (void)kind; (void)p; (void)n; return 0; }
void vein_session_place(uint64_t id, float x, float y, float w, float h, uint32_t shown) { (void)id; (void)x; (void)y; (void)w; (void)h; (void)shown; }
int32_t vein_session_state(uint64_t id, uint64_t *at, uint64_t *len) { (void)id; *at = 0; *len = 0; return 4; }
void vein_session_command(uint64_t id, uint32_t what, uint64_t value) { (void)id; (void)what; (void)value; }
void vein_session_close(uint64_t id) { (void)id; }
uint64_t vein_web_info(uint64_t id, uint8_t *out, size_t cap) { (void)id; (void)out; (void)cap; return 0; }
void vein_web_go(uint64_t id, const uint8_t *p, size_t n) { (void)id; (void)p; (void)n; }
int32_t vein_picture(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_web_next(uint8_t *out, size_t cap, uint64_t *len) { (void)out; (void)cap; *len = 0; return 0; }
void vein_web_ask(uint64_t pane, const uint8_t *p, size_t n) { (void)pane; (void)p; (void)n; }
void vein_web_end(void) {}

int32_t vein_ask_find(uint64_t m, uint8_t *out, size_t cap, uint64_t *len) { (void)m; (void)out; (void)cap; *len = 0; return 0; }
void vein_ask_beside(void) {}
int32_t vein_ask_fill(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_drop_take(uint8_t *out, size_t cap, uint64_t *len, float *x, float *y) { (void)out; (void)cap; *len = 0; *x = 0; *y = 0; return 0; }
int32_t vein_drag_out(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_folders(uint32_t what) { (void)what; return 0; }
void vein_web_give(uint64_t id, const uint8_t *p, size_t n) { (void)id; (void)p; (void)n; }

int32_t vein_pdf_child(void) { return 2; }

int32_t vein_from_web(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
void vein_carry_mark(const uint8_t *a, size_t n, const uint8_t *b, size_t m) { (void)a; (void)n; (void)b; (void)m; }
void vein_renew_tidy(void) {}
int32_t vein_renew_put(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
void vein_renew_open(const uint8_t *p, size_t n) { (void)p; (void)n; }
int32_t vein_renew_can(void) { return 0; }

uint64_t vein_tags_get(const uint8_t *p, size_t n, uint8_t *out, size_t cap) { (void)p; (void)n; (void)out; (void)cap; return 0; }
int32_t vein_tags_put(const uint8_t *p, size_t n, const uint8_t *t, size_t m) { (void)p; (void)n; (void)t; (void)m; return 0; }
int32_t vein_airdrop(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
void vein_recents_ask(void) {}
int32_t vein_recents(uint8_t *out, size_t cap, uint64_t *len) { (void)out; (void)cap; *len = 0; return 0; }
uint64_t vein_info(const uint8_t *p, size_t n, uint8_t *out, size_t cap) {
    char path[4096], when[64]; struct stat s;
    if (n >= sizeof path) return 0;
    memcpy(path, p, n); path[n] = 0;
    if (lstat(path, &s)) return 0;
    struct tm t; localtime_r(&s.st_mtime, &t); strftime(when, sizeof when, "%Y-%m-%d %H:%M", &t);
    int k = snprintf((char *)out, cap, "Modified|%s\nOwner|%u\nPermissions|%o\n", when, (unsigned)s.st_uid, (unsigned)(s.st_mode & 07777));
    return k > 0 && (size_t)k < cap ? (uint64_t)k : 0;
}
int32_t vein_clip_open(const uint8_t *p, size_t n, const uint8_t *t, size_t m) { (void)p; (void)n; (void)t; (void)m; return 0; }
int32_t vein_programs(uint8_t *out, size_t cap, uint64_t *len) { (void)out; (void)cap; *len = 0; return 0; }
int32_t vein_quick(uint32_t what, uint64_t host) { (void)what; (void)host; return 0; }
int32_t vein_friend(uint32_t what, uint64_t host) { (void)what; (void)host; return 0; }
uint64_t vein_openers(const uint8_t *p, size_t n, uint8_t *out, size_t cap) { (void)p; (void)n; (void)out; (void)cap; return 0; }
int32_t vein_open_in(const uint8_t *p, size_t n, const uint8_t *app, size_t m) { (void)p; (void)n; (void)app; (void)m; return 0; }
void vein_opener_ask(const uint8_t *p, size_t n) { (void)p; (void)n; }
uint64_t vein_opener_asked(uint8_t *out, size_t cap) { (void)out; (void)cap; return 0; }
