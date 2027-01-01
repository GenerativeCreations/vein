#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
// A small ZIP writer with its own compressor (RFC 1951): matches found through hash chains, then
// blocks with their own Huffman codes, or stored as they are where that is shorter.
#include "zip.h"
#include <stdlib.h>
#include <string.h>
#include <time.h>
#ifdef _WIN32
#define seek_to _fseeki64
#else
#define seek_to fseeko
#endif

enum { WINDOW = 32768, BUFFER = WINDOW * 2 + 65536, HASHES = 32768, BLOCK = 60000, TOKENS = 30000, LOOKS = 24 };
typedef struct { char *name; uint32_t crc, mode, stamp; uint64_t at, plain, packed; int wide, stored; uint8_t *raw; } Entry; // raw: the record it had in another archive
struct VeinZip {
    FILE *f; int bad; uint64_t at;
    Entry *all; size_t n, room;
    uint8_t *words; size_t many; // the note at the end
    // the file being packed
    uint8_t buf[BUFFER]; size_t from, end;           // [from, end) waits to be packed
    int32_t head[HASHES], prev[WINDOW]; int64_t base; // place in the file of buf[0]
    uint32_t token[TOKENS]; size_t tokens;
    uint32_t bits; int held; uint8_t out[BLOCK * 2]; size_t outs;
    int dull; // blocks left that are not worth searching
};
static uint32_t g_crc[256];

static void put(VeinZip *z, const void *p, size_t n) { if (n && fwrite(p, 1, n, z->f) != n) z->bad = 1; z->at += n; }
static void flush(VeinZip *z) { put(z, z->out, z->outs); z->outs = 0; }
static void bit(VeinZip *z, uint32_t v, int n) {
    z->bits |= v << z->held; z->held += n;
    while (z->held >= 8) { z->out[z->outs++] = (uint8_t)z->bits; z->bits >>= 8; z->held -= 8; if (z->outs == sizeof z->out) flush(z); }
}
static void align(VeinZip *z) { if (z->held) bit(z, 0, 8 - z->held); }

// Code lengths of at most `most` bits for the counts given.
typedef struct { uint32_t count; int16_t left, right; } Knot;
static int by_count(const void *a, const void *b) { const uint32_t *x = a, *y = b; return x[0] != y[0] ? (x[0] < y[0] ? -1 : 1) : (int)x[1] - (int)y[1]; }
static void lengths(const uint32_t *count, int n, int most, uint8_t *len) {
    uint32_t order[320][2]; Knot t[640]; int used = 0; uint32_t per[64] = { 0 }; uint8_t deep[640];
    memset(len, 0, (size_t)n);
    for (int i = 0; i < n; i++) if (count[i]) { order[used][0] = count[i]; order[used++][1] = (uint32_t)i; }
    if (used == 0) { len[0] = 1; return; }
    if (used == 1) { len[order[0][1]] = 1; return; }
    qsort(order, (size_t)used, sizeof order[0], by_count);
    for (int i = 0; i < used; i++) t[i] = (Knot){ order[i][0], -1, -1 };
    int a = 0, b = used, top = used;
    while (top < used * 2 - 1) {
        int pick[2];
        for (int k = 0; k < 2; k++) pick[k] = a < used && (b >= top || t[a].count <= t[b].count) ? a++ : b++;
        t[top++] = (Knot){ t[pick[0]].count + t[pick[1]].count, (int16_t)pick[0], (int16_t)pick[1] };
    }
    deep[top - 1] = 0;
    for (int i = top - 1; i >= used; i--) deep[t[i].left] = deep[t[i].right] = (uint8_t)(deep[i] + 1);
    for (int i = 0; i < used; i++) per[deep[i] > most ? most : deep[i]]++;
    // Too long ones were cut short; others grow until the codes fit again.
    uint64_t sum = 0;
    for (int i = 1; i <= most; i++) sum += (uint64_t)per[i] << (most - i);
    while (sum > 1ull << most) { int i = most - 1; while (!per[i]) i--; per[i]--; per[i + 1] += 2; per[most]--; sum--; }
    int at = used - 1;
    for (int i = 1; i <= most; i++) for (uint32_t k = 0; k < per[i]; k++) len[order[at--][1]] = (uint8_t)i;
}
static void codes(const uint8_t *len, int n, uint16_t *code) {
    uint32_t per[16] = { 0 }, next[16] = { 0 };
    for (int i = 0; i < n; i++) per[len[i]]++;
    per[0] = 0;
    for (int i = 1; i < 16; i++) next[i] = (next[i - 1] + per[i - 1]) << 1;
    for (int i = 0; i < n; i++) {
        uint32_t c = len[i] ? next[len[i]]++ : 0, r = 0;
        for (int k = 0; k < len[i]; k++) { r = r << 1 | (c & 1); c >>= 1; }
        code[i] = (uint16_t)r;
    }
}
static const uint16_t LEN_FROM[29] = { 3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258 };
static const uint8_t LEN_MORE[29] = { 0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0 };
static const uint16_t FAR_FROM[30] = { 1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577 };
static const uint8_t FAR_MORE[30] = { 0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13 };
static int slot(const uint16_t *from, int n, uint32_t v) { int i = n - 1; while (from[i] > v) i--; return i; }

static void stored(VeinZip *z, const uint8_t *p, size_t n, int last) {
    do {
        size_t k = n > 65535 ? 65535 : n;
        bit(z, last && k == n, 1); bit(z, 0, 2); align(z);
        bit(z, (uint32_t)k & 0xff, 8); bit(z, (uint32_t)k >> 8, 8); bit(z, ~(uint32_t)k & 0xff, 8); bit(z, (~(uint32_t)k >> 8) & 0xff, 8);
        flush(z); put(z, p, k);
        p += k; n -= k;
    } while (n);
}

static void block(VeinZip *z, const uint8_t *plain, size_t n, int last) {
    static const uint8_t ORDER[19] = { 16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15 };
    uint32_t lc[286] = { 0 }, fc[30] = { 0 }, cc[19] = { 0 };
    uint8_t ll[286], fl[30], cl[19], runs[320], more[320]; uint16_t lk[286], fk[30], ck[19];
    lc[256] = 1;
    for (size_t i = 0; i < z->tokens; i++) {
        uint32_t t = z->token[i];
        if (t >> 16) { lc[257 + slot(LEN_FROM, 29, (t & 0xffff) )]++; fc[slot(FAR_FROM, 30, t >> 16)]++; } else lc[t]++;
    }
    lengths(lc, 286, 15, ll); lengths(fc, 30, 15, fl);
    int nl = 286, nf = 30, nr = 0, nc = 19;
    while (nl > 257 && !ll[nl - 1]) nl--;
    while (nf > 1 && !fl[nf - 1]) nf--;
    uint8_t both[316]; memcpy(both, ll, (size_t)nl); memcpy(both + nl, fl, (size_t)nf);
    for (int i = 0, all = nl + nf; i < all;) {
        int k = 1; while (i + k < all && both[i + k] == both[i]) k++;
        if (!both[i] && k >= 3) { if (k > 138) k = 138; runs[nr] = k < 11 ? 17 : 18; more[nr++] = (uint8_t)(k < 11 ? k - 3 : k - 11); i += k; }
        else if (k >= 4) { runs[nr] = both[i]; more[nr++] = 0; k--; if (k > 6) k = 6; runs[nr] = 16; more[nr++] = (uint8_t)(k - 3); i += k + 1; }
        else { runs[nr] = both[i]; more[nr++] = 0; i++; }
    }
    for (int i = 0; i < nr; i++) cc[runs[i]]++;
    lengths(cc, 19, 7, cl);
    while (nc > 4 && !cl[ORDER[nc - 1]]) nc--;
    uint64_t cost = 17 + (uint64_t)nc * 3;
    for (int i = 0; i < nr; i++) cost += cl[runs[i]] + (runs[i] == 16 ? 2u : runs[i] == 17 ? 3u : runs[i] == 18 ? 7u : 0u);
    for (int i = 0; i < 286; i++) cost += (uint64_t)lc[i] * (ll[i] + (i > 256 ? LEN_MORE[i - 257] : 0u));
    for (int i = 0; i < 30; i++) cost += (uint64_t)fc[i] * (uint64_t)(fl[i] + FAR_MORE[i]);
    if (cost / 8 >= n + 5) { z->dull = 2; stored(z, plain, n, last); return; }
    codes(ll, 286, lk); codes(fl, 30, fk); codes(cl, 19, ck);
    bit(z, last != 0, 1); bit(z, 2, 2); bit(z, (uint32_t)nl - 257, 5); bit(z, (uint32_t)nf - 1, 5); bit(z, (uint32_t)nc - 4, 4);
    for (int i = 0; i < nc; i++) bit(z, cl[ORDER[i]], 3);
    for (int i = 0; i < nr; i++) { bit(z, ck[runs[i]], cl[runs[i]]); if (runs[i] > 15) bit(z, more[i], runs[i] == 16 ? 2 : runs[i] == 17 ? 3 : 7); }
    for (size_t i = 0; i < z->tokens; i++) {
        uint32_t t = z->token[i];
        if (!(t >> 16)) { bit(z, lk[t], ll[t]); continue; }
        int s = slot(LEN_FROM, 29, t & 0xffff), f = slot(FAR_FROM, 30, t >> 16);
        bit(z, lk[257 + s], ll[257 + s]); bit(z, (t & 0xffff) - LEN_FROM[s], LEN_MORE[s]);
        bit(z, fk[f], fl[f]); bit(z, (t >> 16) - FAR_FROM[f], FAR_MORE[f]);
    }
    bit(z, lk[256], ll[256]);
}

static uint32_t hash_of(const uint8_t *p) { return ((uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16) * 0x9E3779B1u >> 17; }
// Places are kept as distances into the whole file plus one, so moving the buffer changes nothing.
static void note(VeinZip *z, size_t i) {
    if (i + 3 > z->end) return;
    uint32_t h = hash_of(z->buf + i); int32_t at = (int32_t)((z->base + (int64_t)i) & 0x3fffffff);
    z->prev[at & (WINDOW - 1)] = z->head[h]; z->head[h] = at;
}
static size_t find(VeinZip *z, size_t i, size_t *far) {
    size_t best = 0, room = z->end - i; if (room > 258) room = 258;
    if (room < 3) return 0;
    int32_t here = (int32_t)((z->base + (int64_t)i) & 0x3fffffff), at = z->head[hash_of(z->buf + i)];
    for (int k = 0; k < LOOKS && at >= 0; k++) {
        int64_t d = (int64_t)here - at;
        if (d <= 0 || d > WINDOW - 300 || (size_t)d > i) break;
        const uint8_t *a = z->buf + i, *b = a - d;
        if (!best || b[best] == a[best]) {
            size_t n = 0; while (n < room && a[n] == b[n]) n++;
            if (n > best) { best = n; *far = (size_t)d; if (n == room) break; }
        }
        int32_t next = z->prev[at & (WINDOW - 1)]; if (next >= at) break;
        at = next;
    }
    return best >= 3 && !(best == 3 && *far > 4096) ? best : 0;
}

// Packs what waits. Unless it is the end, a block's worth is left so that matches can run on.
static void pack(VeinZip *z, int last) {
    while (last ? z->from < z->end : z->end - z->from >= BLOCK + 300) {
        size_t start = z->from, stop = z->end - start > BLOCK ? start + BLOCK : z->end;
        z->tokens = 0;
        if (z->dull > 0) { z->dull--; z->from = stop; stored(z, z->buf + start, stop - start, last && stop == z->end); }
        else {
            size_t i = start;
            while (i < stop && z->tokens < TOKENS - 1) {
                size_t far = 0, n = find(z, i, &far), far2 = 0;
                note(z, i);
                if (n && n < 32 && i + 1 < stop && find(z, i + 1, &far2) > n) n = 0; // the next one is better
                if (n > stop - i) n = stop - i;
                if (n < 3) { z->token[z->tokens++] = z->buf[i++]; continue; }
                z->token[z->tokens++] = (uint32_t)far << 16 | (uint32_t)n;
                for (size_t k = 1; k < n; k++) note(z, i + k);
                i += n;
            }
            z->from = i;
            block(z, z->buf + start, i - start, last && i == z->end);
        }
        if (last && z->from == z->end) return;
    }
    if (last) { z->tokens = 0; block(z, z->buf, 0, 1); }
}

VeinZip *vein_zip_open(FILE *out) {
    VeinZip *z = calloc(1, sizeof *z); if (!z) return NULL;
    z->f = out;
    if (!g_crc[1]) for (uint32_t i = 0; i < 256; i++) { uint32_t c = i; for (int k = 0; k < 8; k++) c = c & 1 ? c >> 1 ^ 0xEDB88320u : c >> 1; g_crc[i] = c; }
    return z;
}
uint64_t vein_zip_size(VeinZip *z) { return z->at; }

static uint8_t *le(uint8_t *p, uint64_t v, int n) { while (n--) { *p++ = (uint8_t)v; v >>= 8; } return p; }
static void header(VeinZip *z, Entry *e) {
    uint8_t h[64], *p = h; size_t k = strlen(e->name);
    p = le(p, 0x04034b50, 4); p = le(p, e->wide ? 45 : 20, 2); p = le(p, 0x800, 2); p = le(p, e->stored ? 0 : 8, 2); p = le(p, e->stamp, 4); p = le(p, e->crc, 4);
    p = le(p, e->wide ? 0xffffffff : e->packed, 4); p = le(p, e->wide ? 0xffffffff : e->plain, 4); p = le(p, k, 2); p = le(p, e->wide ? 20 : 0, 2);
    put(z, h, (size_t)(p - h)); put(z, e->name, k);
    if (e->wide) { p = le(h, 1, 2); p = le(p, 16, 2); p = le(p, e->plain, 8); p = le(p, e->packed, 8); put(z, h, 20); }
}
static int more(VeinZip *z) {
    if (z->n == z->room) { size_t r = z->room ? z->room * 2 : 64; Entry *a = realloc(z->all, r * sizeof *a); if (!a) { z->bad = 1; return 0; } z->all = a; z->room = r; }
    return 1;
}
int vein_zip_begin(VeinZip *z, const char *name, uint32_t mode, int64_t when, uint64_t size) {
    if (!more(z)) return 0;
    size_t k = strlen(name);
    if (k > 65000) return 0;
    Entry *e = &z->all[z->n]; memset(e, 0, sizeof *e);
    if (!(e->name = malloc(k + 1))) { z->bad = 1; return 0; }
    memcpy(e->name, name, k + 1); z->n++;
    e->mode = mode; e->at = z->at; e->wide = size > 0xf0000000u; e->stored = k && name[k - 1] == '/';
    time_t t = (time_t)when; struct tm m = { 0 };
#ifdef _WIN32
    localtime_s(&m, &t);
#else
    localtime_r(&t, &m);
#endif
    int y = m.tm_year - 80; if (y < 0) { y = 0; m.tm_mon = 0; m.tm_mday = 1; } if (y > 127) y = 127;
    e->stamp = (uint32_t)(y << 25 | (m.tm_mon + 1) << 21 | m.tm_mday << 16 | m.tm_hour << 11 | m.tm_min << 5 | m.tm_sec / 2);
    header(z, e);
    z->from = z->end = 0; z->base = 0; z->bits = 0; z->held = 0; z->outs = 0; z->dull = 0; e->crc = 0xffffffff;
    memset(z->head, 0xff, sizeof z->head); memset(z->prev, 0xff, sizeof z->prev);
    e->packed = z->at;
    return !z->bad;
}
int vein_zip_data(VeinZip *z, const uint8_t *p, size_t n) {
    Entry *e = &z->all[z->n - 1]; uint32_t c = e->crc;
    for (size_t i = 0; i < n; i++) c = g_crc[(c ^ p[i]) & 0xff] ^ c >> 8;
    e->crc = c; e->plain += n;
    while (n) {
        if (z->end == BUFFER) {
            // What lies further back than a match may reach makes room.
            size_t cut = z->from - WINDOW; memmove(z->buf, z->buf + cut, z->end - cut); z->from -= cut; z->end -= cut; z->base += (int64_t)cut;
        }
        size_t k = BUFFER - z->end; if (k > n) k = n;
        memcpy(z->buf + z->end, p, k); z->end += k; p += k; n -= k;
        if (z->end == BUFFER) pack(z, 0);
    }
    return !z->bad;
}
int vein_zip_end(VeinZip *z) {
    Entry *e = &z->all[z->n - 1];
    if (!e->stored) { pack(z, 1); align(z); flush(z); }
    e->packed = z->at - e->packed; e->crc = ~e->crc;
    if (e->stored) e->crc = 0;
    // A file that grew past 4 GB while it was read has no room for its size.
    if (!e->wide && (e->plain > 0xfffffffeu || e->packed > 0xfffffffeu)) { z->bad = 1; return 0; }
    uint64_t end = z->at;
    if (seek_to(z->f, (int64_t)e->at, SEEK_SET)) z->bad = 1;
    header(z, e);
    if (seek_to(z->f, (int64_t)end, SEEK_SET)) z->bad = 1;
    z->at = end;
    return !z->bad;
}
static uint64_t from_le(const uint8_t *p, int n) { uint64_t v = 0; while (n--) v = v << 8 | p[n]; return v; }
// The file as it stands in another archive. What lies before its data comes with it, so the two agree.
int vein_zip_as_is(VeinZip *z, const uint8_t *record, FILE *from, uint64_t at, uint64_t size) {
    size_t n = 46 + (size_t)(from_le(record + 28, 2) + from_le(record + 30, 2) + from_le(record + 32, 2));
    if (!more(z)) return 0;
    Entry *e = &z->all[z->n]; memset(e, 0, sizeof *e);
    if (!(e->raw = malloc(n))) { z->bad = 1; return 0; }
    memcpy(e->raw, record, n); z->n++; e->at = z->at;
    if (seek_to(from, (int64_t)at, SEEK_SET)) { z->bad = 1; return 0; }
    while (size) {
        size_t k = size > sizeof z->buf ? sizeof z->buf : (size_t)size;
        if (fread(z->buf, 1, k, from) != k) { z->bad = 1; return 0; }
        put(z, z->buf, k); size -= k;
    }
    return !z->bad;
}
// What lies in front of the first file, as the program of an archive that opens itself does.
int vein_zip_front(VeinZip *z, const uint8_t *p, size_t n) { put(z, p, n); return !z->bad; }
void vein_zip_words(VeinZip *z, const uint8_t *p, size_t n) { if (n && n < 65536 && (z->words = malloc(n))) { memcpy(z->words, p, n); z->many = n; } }
// Writes a record again with the place where its file lies now.
static void again(VeinZip *z, Entry *e) {
    uint8_t *r = e->raw; size_t n = (size_t)from_le(r + 28, 2), x = (size_t)from_le(r + 30, 2), c = (size_t)from_le(r + 32, 2);
    uint8_t *extra = r + 46 + n, more8[12]; int wide = from_le(r + 42, 4) == 0xffffffff, add = 0;
    if (wide) {
        size_t skip = (from_le(r + 24, 4) == 0xffffffff ? 8u : 0u) + (from_le(r + 20, 4) == 0xffffffff ? 8u : 0u); int found = 0;
        for (size_t i = 0; i + 4 <= x; i += 4 + (size_t)from_le(extra + i + 2, 2))
            if (from_le(extra + i, 2) == 1 && from_le(extra + i + 2, 2) >= skip + 8 && i + 4 + skip + 8 <= x) { le(extra + i + 4 + skip, e->at, 8); found = 1; break; }
        if (!found) { z->bad = 1; return; }
    } else if (e->at > 0xfffffffeu) {
        // A second such block would not be read, so a file that has one for its sizes gets it made longer.
        for (size_t i = 0; i + 4 <= x; i += 4 + (size_t)from_le(extra + i + 2, 2)) if (from_le(extra + i, 2) == 1) {
            size_t k = (size_t)from_le(extra + i + 2, 2), end = i + 4 + k;
            if (end > x) break;
            le(r + 42, 0xffffffff, 4); le(r + 30, x + 8, 2); le(extra + i + 2, k + 8, 2);
            put(z, r, 46 + n + end); le(more8, e->at, 8); put(z, more8, 8); put(z, extra + end, x - end + c); return;
        }
        le(r + 42, 0xffffffff, 4); le(r + 30, x + 12, 2); le(le(le(more8, 1, 2), 8, 2), e->at, 8); add = 12;
    } else le(r + 42, e->at, 4);
    put(z, r, 46 + n + x); put(z, more8, (size_t)add); put(z, extra + x, c);
}
int vein_zip_close(VeinZip *z) {
    uint64_t start = z->at; uint8_t h[128], *p;
    for (size_t i = 0; i < z->n; i++) {
        Entry *e = &z->all[i];
        if (e->raw) { again(z, e); continue; }
        size_t k = strlen(e->name);
        int big = e->wide || e->at > 0xfffffffeu;
        p = le(h, 0x02014b50, 4); p = le(p, 3 << 8 | 45, 2); p = le(p, big ? 45 : 20, 2); p = le(p, 0x800, 2); p = le(p, e->stored ? 0 : 8, 2); p = le(p, e->stamp, 4); p = le(p, e->crc, 4);
        p = le(p, big ? 0xffffffff : e->packed, 4); p = le(p, big ? 0xffffffff : e->plain, 4); p = le(p, k, 2); p = le(p, big ? 28 : 0, 2); p = le(p, 0, 2); p = le(p, 0, 2); p = le(p, 0, 2);
        p = le(p, (uint64_t)e->mode << 16 | (e->stored ? 0x10 : 0), 4); p = le(p, big ? 0xffffffff : e->at, 4);
        put(z, h, (size_t)(p - h)); put(z, e->name, k);
        if (big) { p = le(h, 1, 2); p = le(p, 24, 2); p = le(p, e->plain, 8); p = le(p, e->packed, 8); p = le(p, e->at, 8); put(z, h, 28); }
    }
    uint64_t size = z->at - start, at = z->at;
    int big = z->n > 0xfffe || start > 0xfffffffeu || size > 0xfffffffeu;
    if (big) {
        p = le(h, 0x06064b50, 4); p = le(p, 44, 8); p = le(p, 3 << 8 | 45, 2); p = le(p, 45, 2); p = le(p, 0, 4); p = le(p, 0, 4); p = le(p, z->n, 8); p = le(p, z->n, 8); p = le(p, size, 8); p = le(p, start, 8);
        p = le(p, 0x07064b50, 4); p = le(p, 0, 4); p = le(p, at, 8); p = le(p, 1, 4);
        put(z, h, (size_t)(p - h));
    }
    p = le(h, 0x06054b50, 4); p = le(p, 0, 4); p = le(p, big ? 0xffff : z->n, 2); p = le(p, big ? 0xffff : z->n, 2); p = le(p, big ? 0xffffffff : size, 4); p = le(p, big ? 0xffffffff : start, 4); p = le(p, z->many, 2);
    put(z, h, (size_t)(p - h)); put(z, z->words, z->many);
    int ok = !z->bad && fflush(z->f) == 0;
    for (size_t i = 0; i < z->n; i++) { free(z->all[i].name); free(z->all[i].raw); }
    free(z->words); free(z->all); free(z);
    return ok;
}
