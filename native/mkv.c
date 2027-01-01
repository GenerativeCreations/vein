// Lets the Mac's own player play Matroska and WebM films, which it cannot open by itself.
//
// Nothing is converted or copied. The pictures and sound inside an MKV are the same bytes an MP4
// holds; only the index around them differs. This reads the film's index and writes the MP4 one, so
// that "that index, then the whole film" is a valid MP4. The caller serves the two as one file.
#include "mkv.h"
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

typedef struct { uint64_t at; int64_t t; uint32_t size; uint8_t key; } Frame;
typedef struct {
    uint64_t number, kind, wide, high, show_w, show_h, channels, bits, every; // every: ns per frame, or 0
    double rate;
    char codec[32];
    uint8_t *priv; uint32_t npriv;
    int packed;       // stored in a way that is not plain bytes
    uint8_t head[64]; uint32_t nhead; // the start of its first frame
    Frame *f; size_t n, cap;
} Track;
enum { MOST_TRACKS = 32, MOST_FRAMES = 20000000, MOST_PRIVATE = 1 << 20 };
typedef struct { int fd; uint64_t end, scale; Track t[MOST_TRACKS]; int nt; int bad; size_t frames; } Film;

static size_t get(Film *m, uint64_t at, void *to, size_t n) {
    if (at >= m->end) return 0;
    if (n > m->end - at) n = (size_t)(m->end - at);
    ssize_t r = pread(m->fd, to, n, (off_t)at);
    return r > 0 ? (size_t)r : 0;
}
// A length as EBML writes it. Returns how many bytes it took, or 0. All ones means "not known".
static int vint(const uint8_t *b, size_t n, uint64_t *v, int keep, int *unknown) {
    if (!n || !b[0]) return 0;
    int k = 1; while (!(b[0] & (0x80 >> (k - 1)))) k++;
    if ((size_t)k > n) return 0;
    uint64_t x = keep ? b[0] : b[0] & (0xFF >> k), ones = x == (uint64_t)(0xFF >> k);
    for (int i = 1; i < k; i++) { x = x << 8 | b[i]; if (b[i] != 0xFF) ones = 0; }
    *v = x; if (unknown) *unknown = !keep && ones;
    return k;
}
typedef struct { uint64_t id, at, end; int open; } Piece;
static int piece(Film *m, uint64_t at, uint64_t stop, Piece *p) {
    uint8_t b[12]; size_t n = at < stop ? get(m, at, b, sizeof b) : 0; uint64_t size;
    int a = vint(b, n, &p->id, 1, NULL); if (!a || a > 4) return 0;
    int c = vint(b + a, n - (size_t)a, &size, 0, &p->open); if (!c) return 0;
    p->at = at + (uint64_t)(a + c);
    if (p->at > stop) return 0;
    p->end = p->open || size > stop - p->at ? stop : p->at + size;
    return 1;
}
static uint64_t number(Film *m, Piece p) { uint8_t b[8]; size_t n = p.end - p.at > 8 ? 0 : get(m, p.at, b, (size_t)(p.end - p.at)); uint64_t v = 0; for (size_t i = 0; i < n; i++) v = v << 8 | b[i]; return v; }
static double real(Film *m, Piece p) {
    uint64_t v = number(m, p);
    if (p.end - p.at == 4) { uint32_t w = (uint32_t)v; float f; memcpy(&f, &w, 4); return f; }
    double d = 0; if (p.end - p.at == 8) memcpy(&d, &v, 8); return d;
}

static void track(Film *m, Piece all) {
    if (m->nt == MOST_TRACKS) return;
    Track *t = &m->t[m->nt]; memset(t, 0, sizeof *t); t->channels = 1; t->rate = 8000;
    for (Piece p, q; piece(m, all.at, all.end, &p); all.at = p.end) {
        if (p.id == 0xD7) t->number = number(m, p);
        else if (p.id == 0x83) t->kind = number(m, p);
        else if (p.id == 0x23E383) t->every = number(m, p);
        else if (p.id == 0x86) { size_t n = p.end - p.at < 31 ? (size_t)(p.end - p.at) : 31; n = get(m, p.at, t->codec, n); t->codec[n] = 0; }
        else if (p.id == 0x63A2 && !t->priv && p.end - p.at <= MOST_PRIVATE) {
            uint32_t n = (uint32_t)(p.end - p.at);
            t->priv = malloc(n + 1); if (t->priv) t->npriv = (uint32_t)get(m, p.at, t->priv, n);
        }
        else if (p.id == 0x6D80) t->packed = 1;
        else if (p.id == 0xE0 || p.id == 0xE1) for (uint64_t at = p.at; piece(m, at, p.end, &q); at = q.end) {
            if (q.id == 0xB0) t->wide = number(m, q); else if (q.id == 0xBA) t->high = number(m, q);
            else if (q.id == 0x54B0) t->show_w = number(m, q); else if (q.id == 0x54BA) t->show_h = number(m, q);
            else if (q.id == 0xB5) t->rate = real(m, q); else if (q.id == 0x9F) t->channels = number(m, q); else if (q.id == 0x6264) t->bits = number(m, q);
        }
    }
    if ((t->kind == 1 || t->kind == 2) && t->number) m->nt++; else free(t->priv);
}

static void add(Film *m, Track *t, uint64_t at, uint64_t size, int64_t when, int key) {
    if (!size || size > 0x7FFFFFFF || at + size > m->end) return;
    if (m->frames >= MOST_FRAMES) { m->bad = 1; return; }
    if (t->n == t->cap) { size_t c = t->cap ? t->cap * 2 : 1024; Frame *f = realloc(t->f, c * sizeof *f); if (!f) { m->bad = 1; return; } t->f = f; t->cap = c; }
    if (!t->n) t->nhead = (uint32_t)get(m, at, t->head, size < sizeof t->head ? (size_t)size : sizeof t->head);
    t->f[t->n++] = (Frame){ at, when, (uint32_t)size, (uint8_t)key }; m->frames++;
}
enum { NEXT = -1 }; // "just after the frame before it", for frames that share a block

static void block(Film *m, Piece p, int64_t base, int simple, int key) {
    uint8_t b[1100]; size_t n = get(m, p.at, b, 16); if (n > p.end - p.at) n = (size_t)(p.end - p.at);
    uint64_t no; int a = vint(b, n, &no, 0, NULL); if (!a || (size_t)a + 3 > n) return;
    Track *t = NULL; for (int i = 0; i < m->nt; i++) if (m->t[i].number == no) t = &m->t[i];
    if (!t || t->packed) return;
    int64_t when = base + (int16_t)(b[a] << 8 | b[a + 1]); uint8_t flags = b[a + 2];
    if (when < 0) when = 0;
    if ((double)when * (double)m->scale > 1e16) { m->bad = 1; return; } // a film of months is a damaged one
    if (simple) key = flags >> 7;
    uint64_t at = p.at + (uint64_t)a + 3; int lace = flags >> 1 & 3;
    if (!lace) { add(m, t, at, p.end - at, when, key); return; }
    n = get(m, at, b, sizeof b); if (n > p.end - at) n = (size_t)(p.end - at);
    if (!n) return;
    int count = b[0] + 1; size_t i = 1; uint64_t size[256], sum = 0;
    if (lace == 2) { if ((p.end - at - 1) % (uint64_t)count) return; for (int k = 0; k < count; k++) size[k] = (p.end - at - 1) / (uint64_t)count; }
    else {
        for (int k = 0; k < count - 1; k++) {
            if (lace == 1) { size[k] = 0; for (;;) { if (i >= n) return; size[k] += b[i]; if (b[i++] != 255) break; } }
            else { uint64_t v; int c = vint(b + i, n - i, &v, 0, NULL); if (!c) return; i += (size_t)c;
                   if (k) { int64_t d = (int64_t)v - (((int64_t)1 << (7 * c - 1)) - 1), s = (int64_t)size[k - 1] + d; if (s < 0) return; v = (uint64_t)s; } size[k] = v; }
            if (size[k] > p.end - at) return;
            sum += size[k];
        }
        if (at + i + sum > p.end) return;
        size[count - 1] = p.end - at - i - sum;
    }
    at += i;
    for (int k = 0; k < count; k++) { add(m, t, at, size[k], k ? NEXT : when, 1); at += size[k]; }
}

static int top(uint64_t id) { return id == 0x1F43B675 || id == 0x1C53BB6B || id == 0x1654AE6B || id == 0x1549A966 || id == 0x114D9B74 || id == 0x1941A469 || id == 0x1043A770 || id == 0x1254C367 || id == 0x18538067 || id == 0x1A45DFA3; }

static uint64_t cluster(Film *m, Piece c) {
    int64_t base = 0; Piece p, q; uint64_t at = c.at;
    for (; !m->bad && piece(m, at, c.end, &p) && !(c.open && top(p.id)); at = p.end) {
        if (p.id == 0xE7) base = (int64_t)(number(m, p) & 0xFFFFFFFFFFFF);
        else if (p.id == 0xA3) block(m, p, base, 1, 0);
        else if (p.id == 0xA0) {
            Piece b = { 0 }; int key = 1;
            for (uint64_t k = p.at; piece(m, k, p.end, &q); k = q.end) { if (q.id == 0xA1) b = q; else if (q.id == 0xFB) key = 0; }
            if (b.id) block(m, b, base, 0, key);
        }
    }
    return at;
}

// ---- writing the MP4 index ----
typedef struct { uint8_t *b; size_t n, cap; int bad; } Out;
static void raw(Out *o, const void *p, size_t n) {
    if (o->bad) return;
    if (o->n + n > o->cap) { size_t c = (o->n + n) * 2; uint8_t *b = realloc(o->b, c); if (!b) { o->bad = 1; return; } o->b = b; o->cap = c; }
    if (n) memcpy(o->b + o->n, p, n);
    o->n += n;
}
static void num(Out *o, uint64_t v, int n) { uint8_t b[8]; for (int i = 0; i < n; i++) b[i] = (uint8_t)(v >> (8 * (n - 1 - i))); raw(o, b, (size_t)n); }
static void zero(Out *o, int n) { while (n-- > 0) num(o, 0, 1); }
static size_t open_box(Out *o, const char *name) { size_t at = o->n; num(o, 0, 4); raw(o, name, 4); return at; }
static void put32(Out *o, size_t at, uint64_t v) { if (!o->bad) for (int i = 0; i < 4; i++) o->b[at + (size_t)i] = (uint8_t)(v >> (24 - 8 * i)); }
static void shut(Out *o, size_t at) { put32(o, at, o->n - at); }

static int is(const Track *t, const char *c) { return !strcmp(t->codec, c); }
static int is_aac(const Track *t) { return !strncmp(t->codec, "A_AAC", 5); }

// The bits AC-3 and E-AC-3 keep at the front of every frame.
static uint32_t bits(const uint8_t *b, int at, int n) { uint32_t v = 0; for (; n--; at++) v = v << 1 | (b[at >> 3] >> (7 - (at & 7)) & 1); return v; }

// How long one frame of sound lasts, in samples; 0 when only the film's own times tell.
static uint32_t samples(Track *t) {
    if (is_aac(t)) return 1024;
    if (is(t, "A_AC3")) return 1536;
    if (is(t, "A_MPEG/L3")) return t->rate >= 32000 ? 1152 : 576;
    if (is(t, "A_EAC3") && t->nhead > 5) { static const uint16_t s[] = { 256, 512, 768, 1536 }; return bits(t->head, 32, 2) == 3 ? 1536 : s[bits(t->head, 34, 2)]; }
    return 0;
}
static int known(Track *t) {
    if (!t->n || t->packed) return 0;
    if (t->kind == 1) return t->wide && t->high && t->wide < 65536 && t->high < 65536 && ((is(t, "V_MPEG4/ISO/AVC") && t->npriv > 6) || (is(t, "V_MPEGH/ISO/HEVC") && t->npriv > 22) || (is(t, "V_AV1") && t->npriv > 3) || is(t, "V_VP9"));
    if (!(t->rate >= 1000 && t->rate <= 768000) || !t->channels || t->channels > 64) return 0;
    if (is_aac(t)) return t->npriv >= 2 && t->npriv < 64;
    if (is(t, "A_AC3") || is(t, "A_EAC3")) return t->nhead > 7 && t->head[0] == 0x0B && t->head[1] == 0x77;
    return is(t, "A_MPEG/L3") || (is(t, "A_OPUS") && t->npriv >= 19) || (is(t, "A_FLAC") && t->npriv >= 42);
}

static void describe(Out *o, Track *t) {
    size_t d = open_box(o, "stsd"), e, x; num(o, 0, 4); num(o, 1, 4);
    if (t->kind == 1) {
        const char *n = is(t, "V_VP9") ? "vp09" : is(t, "V_AV1") ? "av01" : is(t, "V_MPEGH/ISO/HEVC") ? "hvc1" : "avc1";
        e = open_box(o, n); zero(o, 6); num(o, 1, 2); zero(o, 16); num(o, t->wide, 2); num(o, t->high, 2);
        num(o, 0x480000, 4); num(o, 0x480000, 4); num(o, 0, 4); num(o, 1, 2); zero(o, 32); num(o, 24, 2); num(o, 0xFFFF, 2);
        x = open_box(o, n[0] == 'v' ? "vpcC" : n[1] == 'v' && n[2] == '0' ? "av1C" : n[0] == 'h' ? "hvcC" : "avcC");
        if (n[0] != 'v') raw(o, t->priv, t->npriv);
        else { // profile from the first frame; ten-bit for profiles 2 and 3
            uint8_t b = t->head[0]; int profile = (b >> 5 & 1) | (b >> 3 & 2);
            num(o, 1, 1); zero(o, 3); num(o, (uint64_t)profile, 1); num(o, t->wide * t->high > 2228224 ? 51 : 41, 1); num(o, profile >= 2 ? 0xA2 : 0x82, 1); num(o, 1, 1); num(o, 1, 1); num(o, 1, 1); num(o, 0, 2);
        }
        shut(o, x);
    } else {
        const char *n = is(t, "A_AC3") ? "ac-3" : is(t, "A_EAC3") ? "ec-3" : is(t, "A_OPUS") ? "Opus" : is(t, "A_FLAC") ? "fLaC" : "mp4a";
        e = open_box(o, n); zero(o, 6); num(o, 1, 2); zero(o, 8); num(o, t->channels, 2); num(o, t->bits && n[0] == 'f' ? t->bits : 16, 2); num(o, 0, 4);
        num(o, t->rate < 65536 ? (uint64_t)t->rate << 16 : 0, 4);
        if (n[0] == 'm') {
            uint32_t p = is_aac(t) ? t->npriv : 0;
            x = open_box(o, "esds"); num(o, 0, 4);
            num(o, 3, 1); num(o, 3 + 2 + 13 + (p ? 2 + p : 0) + 3, 1); num(o, 0, 3);
            num(o, 4, 1); num(o, 13 + (p ? 2 + p : 0), 1); num(o, p ? 0x40 : 0x6B, 1); num(o, 0x15, 1); zero(o, 11);
            if (p) { num(o, 5, 1); num(o, p, 1); raw(o, t->priv, p); }
            num(o, 6, 1); num(o, 1, 1); num(o, 2, 1); shut(o, x);
        } else if (n[0] == 'a') {
            const uint8_t *h = t->head; uint32_t mode = bits(h, 48 - 5 + 5, 3), at = 51;
            uint32_t code = h[4] >> 6, size = h[4] & 63, id = h[5] >> 3, kind = h[5] & 7;
            if ((mode & 1) && mode != 1) at += 2;
            if (mode & 4) at += 2;
            if (mode == 2) at += 2;
            x = open_box(o, "dac3"); num(o, code << 22 | id << 17 | kind << 14 | mode << 11 | bits(h, (int)at, 1) << 10 | (size >> 1) << 5, 3); shut(o, x);
        } else if (n[0] == 'e') {
            const uint8_t *h = t->head; uint32_t code = bits(h, 32, 2), mode = bits(h, 36, 3), low = bits(h, 39, 1), id = bits(h, 40, 5);
            uint64_t bytes = (bits(h, 21, 11) + 1) * 2, one = samples(t);
            x = open_box(o, "dec3"); num(o, (uint64_t)(bytes * 8 * t->rate / (double)one / 1000) << 3 & 0xFFF8, 2);
            num(o, code << 22 | id << 17 | mode << 9 | low << 8, 3); shut(o, x);
        } else if (n[0] == 'O') {
            const uint8_t *p = t->priv; // the same facts, with the larger numbers the other way round
            x = open_box(o, "dOps"); num(o, 0, 1); num(o, p[9], 1); num(o, p[10] | p[11] << 8, 2); num(o, p[12] | p[13] << 8 | (uint64_t)p[14] << 16 | (uint64_t)p[15] << 24, 4); num(o, p[16] | p[17] << 8, 2); raw(o, p + 18, t->npriv - 18); shut(o, x);
        } else { x = open_box(o, "dfLa"); num(o, 0, 4); size_t s = 4; raw(o, "\x80\0\0\x22", 4); raw(o, t->priv + s + 4, 34); shut(o, x); }
    }
    shut(o, e); shut(o, d);
}

static int by_time(const void *a, const void *b) { int64_t x = *(const int64_t *)a, y = *(const int64_t *)b; return (x > y) - (x < y); }

// One track. Returns its length in milliseconds.
static uint64_t write_track(Film *m, Out *o, Track *t, uint32_t id, uint64_t base) {
    double tick = (double)m->scale / 1e9; // seconds in one unit of the film's clock
    uint32_t one = t->kind == 2 ? samples(t) : 0;
    uint32_t rate = t->kind == 2 ? (uint32_t)(is(t, "A_OPUS") ? 48000 : t->rate) : 90000;
    int64_t *when = malloc(t->n * sizeof *when), *order = malloc(t->n * sizeof *order);
    if (!when || !order) { free(when); free(order); o->bad = 1; return 0; }
    int64_t usual = one ? one : t->every ? (int64_t)((double)t->every / 1e9 * rate + 0.5) : 0;
    if (!usual && t->n > 1 && t->f[t->n - 1].t > t->f[0].t) usual = (int64_t)((double)(t->f[t->n - 1].t - t->f[0].t) * tick * rate / (double)(t->n - 1));
    if (usual < 1) usual = rate / 25;
    for (size_t i = 0; i < t->n; i++) {
        int64_t w = t->f[i].t == NEXT ? (i ? when[i - 1] + usual : 0) : (int64_t)((double)t->f[i].t * tick * rate + 0.5);
        // Film times are rounded; sound that follows on exactly is kept exact, and real gaps stay.
        if (one && i) { int64_t next = when[i - 1] + one, off = w - next; if (off < (int64_t)rate / 10 && off > -(int64_t)rate / 10) w = next; }
        if (t->kind == 2 && i && w <= when[i - 1]) w = when[i - 1] + 1;
        when[i] = w;
    }
    memcpy(order, when, t->n * sizeof *when);
    if (t->kind == 1) qsort(order, t->n, sizeof *order, by_time);
    int64_t first = order[0], last = order[t->n - 1] + usual;
    uint64_t ms = (uint64_t)((double)(last - first) * 1000 / rate), late = (uint64_t)((double)first * 1000 / rate);

    size_t trak = open_box(o, "trak"), x = open_box(o, "tkhd");
    num(o, 3, 4); zero(o, 8); num(o, id, 4); num(o, 0, 4); num(o, late + ms, 4); zero(o, 8); num(o, 0, 2); num(o, t->kind == 2, 2); num(o, t->kind == 2 ? 0x100 : 0, 2); num(o, 0, 2);
    static const uint32_t plain[9] = { 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000 }; for (int i = 0; i < 9; i++) num(o, plain[i], 4);
    uint64_t w = t->wide, h = t->high; // shown shape, when it differs from the stored one
    if (t->show_w && t->show_h && t->kind == 1) w = h * t->show_w / t->show_h;
    if (w > 65535) w = 65535;
    num(o, w << 16, 4); num(o, h << 16, 4); shut(o, x);
    if (late) { size_t e = open_box(o, "edts"); x = open_box(o, "elst"); num(o, 0, 4); num(o, 2, 4); num(o, late, 4); num(o, 0xFFFFFFFF, 4); num(o, 0x10000, 4); num(o, ms, 4); num(o, 0, 4); num(o, 0x10000, 4); shut(o, x); shut(o, e); }
    size_t mdia = open_box(o, "mdia");
    x = open_box(o, "mdhd"); num(o, 0x01000000, 4); zero(o, 16); num(o, rate, 4); num(o, (uint64_t)(last - first), 8); num(o, 0x55C4, 2); num(o, 0, 2); shut(o, x);
    x = open_box(o, "hdlr"); zero(o, 8); raw(o, t->kind == 1 ? "vide" : "soun", 4); zero(o, 13); shut(o, x);
    size_t minf = open_box(o, "minf");
    if (t->kind == 1) { x = open_box(o, "vmhd"); num(o, 1, 4); zero(o, 8); } else { x = open_box(o, "smhd"); zero(o, 8); }
    shut(o, x);
    size_t dinf = open_box(o, "dinf"), dref = open_box(o, "dref"); num(o, 0, 4); num(o, 1, 4); x = open_box(o, "url "); num(o, 1, 4); shut(o, x); shut(o, dref); shut(o, dinf);
    size_t stbl = open_box(o, "stbl"); describe(o, t);

    x = open_box(o, "stts"); num(o, 0, 4); size_t count = o->n; num(o, 0, 4); uint32_t runs = 0;
    for (size_t i = 0; i < t->n;) {
        int64_t d = i + 1 < t->n ? order[i + 1] - order[i] : usual; size_t k = i + 1;
        while (k < t->n && (k + 1 < t->n ? order[k + 1] - order[k] : usual) == d) k++;
        num(o, k - i, 4); num(o, (uint64_t)d, 4); runs++; i = k;
    }
    put32(o, count, runs); shut(o, x);
    if (t->kind == 1) {
        int mixed = 0, keys = 0; for (size_t i = 0; i < t->n; i++) { mixed |= when[i] != order[i]; keys += t->f[i].key; }
        if (mixed) {
            x = open_box(o, "ctts"); num(o, 0x01000000, 4); count = o->n; num(o, 0, 4); runs = 0;
            for (size_t i = 0; i < t->n;) { int64_t d = when[i] - order[i]; size_t k = i + 1; while (k < t->n && when[k] - order[k] == d) k++; num(o, k - i, 4); num(o, (uint64_t)d, 4); runs++; i = k; }
            put32(o, count, runs); shut(o, x);
        }
        if (keys && (size_t)keys < t->n) { x = open_box(o, "stss"); num(o, 0, 4); num(o, (uint64_t)keys, 4); for (size_t i = 0; i < t->n; i++) if (t->f[i].key) num(o, i + 1, 4); shut(o, x); }
    }
    x = open_box(o, "stsc"); num(o, 0, 4); num(o, 1, 4); num(o, 1, 4); num(o, 1, 4); num(o, 1, 4); shut(o, x);
    x = open_box(o, "stsz"); num(o, 0, 8); num(o, t->n, 4); for (size_t i = 0; i < t->n; i++) num(o, t->f[i].size, 4); shut(o, x);
    x = open_box(o, "co64"); num(o, 0, 4); num(o, t->n, 4); for (size_t i = 0; i < t->n; i++) num(o, base + t->f[i].at, 8); shut(o, x);
    shut(o, stbl); shut(o, minf); shut(o, mdia); shut(o, trak);
    free(when); free(order);
    return late + ms;
}

static void write_all(Film *m, Out *o, Track **use, int n, uint64_t base) {
    size_t x = open_box(o, "ftyp"); raw(o, "isom\0\0\2\0isomiso2mp41", 20); shut(o, x);
    size_t moov = open_box(o, "moov"), at; x = open_box(o, "mvhd"); num(o, 0, 4); zero(o, 8); num(o, 1000, 4); at = o->n; num(o, 0, 4); num(o, 0x10000, 4); num(o, 0x100, 2); zero(o, 10);
    static const uint32_t plain[9] = { 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000 }; for (int i = 0; i < 9; i++) num(o, plain[i], 4);
    zero(o, 24); num(o, (uint64_t)n + 1, 4); shut(o, x);
    uint64_t longest = 0;
    for (int i = 0; i < n; i++) { uint64_t ms = write_track(m, o, use[i], (uint32_t)i + 1, base); if (ms > longest) longest = ms; }
    put32(o, at, longest); shut(o, moov);
    num(o, 1, 4); raw(o, "mdat", 4); num(o, m->end + 16, 8);
}

uint8_t *vein_mkv_head(const char *path, size_t *n) {
    *n = 0;
    Film *m = calloc(1, sizeof *m); if (!m) return NULL;
    struct stat st; Out o = { 0 }; Piece p, s;
    m->scale = 1000000; m->fd = open(path, O_RDONLY | O_CLOEXEC);
    if (m->fd < 0 || fstat(m->fd, &st) || st.st_size <= 0) goto done;
    m->end = (uint64_t)st.st_size;
    if (!piece(m, 0, m->end, &p) || p.id != 0x1A45DFA3) goto done;
    if (!piece(m, p.end, m->end, &s) || s.id != 0x18538067) goto done;
    for (uint64_t at = s.at; !m->bad && piece(m, at, s.end, &p);) {
        at = p.end;
        if (p.id == 0x1549A966) { for (Piece q; piece(m, p.at, p.end, &q); p.at = q.end) if (q.id == 0x2AD7B1) m->scale = number(m, q); }
        else if (p.id == 0x1654AE6B && !m->nt) { for (Piece q; piece(m, p.at, p.end, &q); p.at = q.end) if (q.id == 0xAE) track(m, q); }
        else if (p.id == 0x1F43B675) at = cluster(m, p);
    }
    if (m->bad || !m->scale || m->scale > 1000000000) goto done;
    // One picture track and one sound track, the first of each that the Mac can play.
    Track *use[2]; int count = 0, film = 0, wants = 0;
    for (int i = 0; i < m->nt; i++) wants |= m->t[i].kind == 1 && m->t[i].n;
    for (int i = 0; i < m->nt && !film; i++) if (m->t[i].kind == 1 && known(&m->t[i])) { use[count++] = &m->t[i]; film = 1; }
    if (wants && !film) goto done;
    for (int i = 0; i < m->nt; i++) if (m->t[i].kind == 2 && known(&m->t[i])) { use[count++] = &m->t[i]; break; }
    if (!count) goto done;
    write_all(m, &o, use, count, 0);
    uint64_t base = o.n; o.n = 0;
    write_all(m, &o, use, count, base);
done:
    if (m->fd >= 0) close(m->fd);
    for (int i = 0; i < m->nt; i++) { free(m->t[i].priv); free(m->t[i].f); }
    if (o.bad || m->bad || !o.n) { free(o.b); o.b = NULL; o.n = 0; }
    free(m);
    *n = o.n;
    return o.b;
}
