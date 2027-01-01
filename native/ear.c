// Vein's ear: the microphone, and TinyASR (github.com/dkaraush/tinyasr, Apache 2.0), which turns speech into words.
//
// One thread owns the microphone and the model. The window only leaves wishes (start, stop) and picks up what was
// heard, so it never waits. Sound is kept nowhere: it goes from the microphone into the model and is gone.
// TinyASR is a library beside Vein, not a part of it, so Vein also builds and runs without it.
#ifndef _WIN32
#define _GNU_SOURCE
#endif
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int vein_ear_file(int i, char *out, size_t cap); // brain.c
void vein_library_file(const char *name, char *out, size_t cap);

enum { RATE = 16000, CHUNK = RATE / 10, HEARD = 65536 };
enum { NO_LIBRARY = 0, NO_MODEL = 1, OFF = 2, WAKING = 3, LISTENING = 4, FINISHING = 5, NO_MIC = 6, BROKEN = 7, NOT_ALLOWED = 8 };

#ifdef _WIN32
#include <windows.h>
#include <mmsystem.h>
#include <process.h>
typedef CRITICAL_SECTION Lock;
#define lock_on EnterCriticalSection
#define lock_off LeaveCriticalSection
#define nap(ms) Sleep(ms)
#define THREAD static unsigned __stdcall
static uint64_t now_ms(void) { return GetTickCount64(); }
#else
#include <dlfcn.h>
#include <pthread.h>
#include <time.h>
#include <unistd.h>
typedef pthread_mutex_t Lock;
#define lock_on pthread_mutex_lock
#define lock_off pthread_mutex_unlock
#define nap(ms) usleep((ms) * 1000)
#define THREAD static void *
static uint64_t now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (uint64_t)t.tv_sec * 1000 + (uint64_t)t.tv_nsec / 1000000; }
#endif

static Lock g_lock;
static volatile int g_state = OFF, g_want, g_thread, g_init;
static volatile float g_level;
static char g_words[4096];               // names to expect
static char g_heard[HEARD]; static size_t g_heard_n; // lines of TinyASR's JSON, not picked up yet

static void init(void) {
    if (g_init) return;
    g_init = 1;
#ifdef _WIN32
    InitializeCriticalSection(&g_lock);
#else
    pthread_mutex_init(&g_lock, NULL);
#endif
}

// ---- the library

typedef struct Models Models; typedef struct Session Session;
static struct {
    uint32_t (*version)(void);
    Models *(*load)(const uint8_t *, size_t, const uint8_t *, size_t, char *, size_t);
    void (*drop)(Models *);
    void (*threads)(Models *, uint32_t);
    Session *(*begin)(const Models *, const char *, double (*)(void), uint32_t, int, char *, size_t);
    const char *(*push)(Session *, const float *, size_t);
    const char *(*finish)(Session *);
    void (*context)(Session *, const char *, const char *, const char *, float);
    void (*end)(Session *);
} T;

#ifdef _WIN32
static wchar_t *to_wide(const char *s) {
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
    wchar_t *w = malloc((size_t)(n + 1) * sizeof *w);
    if (w) MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n);
    return w;
}
// Vein.exe carries the library after the program: pieces of an 8 letter name, a length and the bytes (tools/ship.py).
// It is compared and written out each time, so a changed copy in the folder is never the one that loads.
static uint8_t *carried(const char *tag, DWORD *n) {
    wchar_t me[1024]; GetModuleFileNameW(NULL, me, 1024);
    HANDLE f = CreateFileW(me, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (f == INVALID_HANDLE_VALUE) return NULL;
    const uint8_t *base = (const uint8_t *)GetModuleHandleW(NULL);
    const IMAGE_NT_HEADERS *nt = (const IMAGE_NT_HEADERS *)(base + ((const IMAGE_DOS_HEADER *)base)->e_lfanew);
    const IMAGE_SECTION_HEADER *s = IMAGE_FIRST_SECTION(nt);
    DWORD at = 0, k = 0; uint8_t head[12], *lib = NULL;
    for (int i = 0; i < nt->FileHeader.NumberOfSections; i++) if (s[i].PointerToRawData + s[i].SizeOfRawData > at) at = s[i].PointerToRawData + s[i].SizeOfRawData;
    for (int i = 0; i < 4 && !lib; i++) {
        SetFilePointer(f, (LONG)at, NULL, FILE_BEGIN);
        if (!ReadFile(f, head, 12, &k, NULL) || k != 12 || memcmp(head, "VEIN", 4)) break;
        memcpy(n, head + 8, 4);
        if (*n > 33554432) break;
        if (memcmp(head, tag, 8)) { at += 12 + *n; continue; }
        lib = malloc(*n);
        if (!lib || !ReadFile(f, lib, *n, &k, NULL) || k != *n) { free(lib); lib = NULL; break; }
    }
    CloseHandle(f);
    return lib;
}
void *vein_library(const char *tag, const char *name) {
    char p8[1200], file[80]; DWORD n = 0, k = 0;
    uint8_t *lib = carried(tag, &n), *old = NULL;
    if (!lib) return NULL;
    snprintf(file, sizeof file, "%s.dll", name);
    vein_library_file(file, p8, sizeof p8);
    wchar_t *p = to_wide(p8); void *m = NULL; int same = 0;
    // Held open for reading only, so nothing can swap the file between the look and the load.
    HANDLE f = p ? CreateFileW(p, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL) : INVALID_HANDLE_VALUE;
    for (int turn = 0; p && turn < 2 && !same; turn++) {
        if (f != INVALID_HANDLE_VALUE) {
            old = malloc(n);
            same = old && GetFileSize(f, NULL) == n && ReadFile(f, old, n, &k, NULL) && k == n && !memcmp(old, lib, n);
            free(old);
            if (same) break;
            CloseHandle(f); f = INVALID_HANDLE_VALUE;
        }
        if (turn) break;
        HANDLE o = CreateFileW(p, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
        if (o == INVALID_HANDLE_VALUE) break;
        WriteFile(o, lib, n, &k, NULL); CloseHandle(o);
        f = CreateFileW(p, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    }
    if (same) m = LoadLibraryExW(p, NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (f != INVALID_HANDLE_VALUE) CloseHandle(f);
    free(p); free(lib);
    return m;
}
#define SYMBOL(m, n) (void *)GetProcAddress(m, n)
#elif defined __APPLE__
int vein_mac_library(const char *name, char *out, size_t cap); // Vein.app/Contents/Frameworks/lib….dylib
void *vein_library(const char *tag, const char *name) { char p[1200]; (void)tag; return vein_mac_library(name, p, sizeof p) ? dlopen(p, RTLD_NOW | RTLD_LOCAL) : NULL; }
#define SYMBOL dlsym
#else
void *vein_library(const char *tag, const char *name) { char p[1200], file[80]; (void)tag; snprintf(file, sizeof file, "lib%s.so", name); vein_library_file(file, p, sizeof p); return dlopen(p, RTLD_NOW | RTLD_LOCAL); }
#define SYMBOL dlsym
#endif

static int library(void) {
    static int known = -1;
    if (known >= 0) return known;
    void *m = vein_library("VEINEAR1", "tinyasr");
    if (!m) return known = 0;
    T.version = SYMBOL(m, "tinyasr_version"); T.load = SYMBOL(m, "tinyasr_load"); T.drop = SYMBOL(m, "tinyasr_free");
    T.threads = SYMBOL(m, "tinyasr_set_threads"); T.begin = SYMBOL(m, "tinyasr_session_new"); T.push = SYMBOL(m, "tinyasr_session_push");
    T.finish = SYMBOL(m, "tinyasr_session_finish"); T.context = SYMBOL(m, "tinyasr_session_set_context"); T.end = SYMBOL(m, "tinyasr_session_free");
    known = T.version && T.version() == 10 && T.load && T.drop && T.threads && T.begin && T.push && T.finish && T.context && T.end;
    return known;
}

// ---- unpacking the models. The downloads were checked against their sums; damage since then still ends in NULL.

typedef struct { const uint8_t *in; size_t n, at; uint32_t bits; int have, bad; uint8_t *out; size_t cap, len; } Flate;
static uint32_t take(Flate *f, int n) {
    while (f->have < n) { if (f->at >= f->n) { f->bad = 1; return 0; } f->bits |= (uint32_t)f->in[f->at++] << f->have; f->have += 8; }
    uint32_t v = f->bits & ((1u << n) - 1); f->bits >>= n; f->have -= n; return v;
}
typedef struct { uint16_t count[16], sym[288], fast[512]; } Tree; // fast: length << 12 | symbol for codes of up to 9 bits
static void grow_tree(Tree *t, const uint8_t *len, int n) {
    uint16_t off[16] = { 0 };
    memset(t->count, 0, sizeof t->count);
    for (int i = 0; i < n; i++) t->count[len[i]]++;
    t->count[0] = 0;
    for (int i = 1; i < 15; i++) off[i + 1] = off[i] + t->count[i];
    for (int i = 0; i < n; i++) if (len[i]) t->sym[off[len[i]]++] = (uint16_t)i;
    memset(t->fast, 0, sizeof t->fast);
    for (int i = 1, code = 0, at = 0; i <= 9; i++, code <<= 1) for (int c = 0; c < t->count[i]; c++, code++, at++) {
        int back = 0; for (int b = 0; b < i; b++) back |= (code >> b & 1) << (i - 1 - b);
        for (; back < 512; back += 1 << i) t->fast[back] = (uint16_t)(i << 12 | t->sym[at]);
    }
}
static int symbol(Flate *f, const Tree *t) {
    while (f->have < 9 && f->at < f->n) { f->bits |= (uint32_t)f->in[f->at++] << f->have; f->have += 8; }
    int hit = t->fast[f->bits & 511], used = hit >> 12;
    if (hit && used <= f->have) { f->bits >>= used; f->have -= used; return hit & 4095; }
    int code = 0, first = 0, at = 0;
    for (int i = 1; i < 16; i++) {
        code |= (int)take(f, 1); if (f->bad) return -1;
        int c = t->count[i];
        if (code - c < first) return t->sym[at + code - first];
        at += c; first = (first + c) << 1; code <<= 1;
    }
    f->bad = 1; return -1;
}
static void put(Flate *f, uint8_t b) { if (f->len < f->cap) f->out[f->len++] = b; else f->bad = 1; }
static void inflate(Flate *f) {
    static const uint16_t LB[] = { 3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258 }, DB[] = { 1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577 };
    static const uint8_t LX[] = { 0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0 }, DX[] = { 0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13 }, ORDER[] = { 16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15 };
    for (int last = 0; !last && !f->bad;) {
        last = (int)take(f, 1);
        uint32_t kind = take(f, 2);
        if (kind == 0) {
            f->at -= (size_t)(f->have / 8); f->bits = 0; f->have = 0; // whole bytes read ahead go back
            if (f->at + 4 > f->n) { f->bad = 1; return; }
            size_t n = f->in[f->at] | (size_t)f->in[f->at + 1] << 8; f->at += 4;
            if (f->at + n > f->n || f->len + n > f->cap) { f->bad = 1; return; }
            memcpy(f->out + f->len, f->in + f->at, n); f->at += n; f->len += n;
            continue;
        }
        uint8_t len[320] = { 0 }; Tree lit, dist;
        if (kind == 1) {
            for (int i = 0; i < 288; i++) len[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
            grow_tree(&lit, len, 288); memset(len, 5, 30); grow_tree(&dist, len, 30);
        } else if (kind == 2) {
            int nl = (int)take(f, 5) + 257, nd = (int)take(f, 5) + 1, nc = (int)take(f, 4) + 4, i = 0;
            if (nl > 286 || nd > 30) { f->bad = 1; return; }
            for (int k = 0; k < nc; k++) len[ORDER[k]] = (uint8_t)take(f, 3);
            grow_tree(&lit, len, 19); memset(len, 0, sizeof len);
            while (i < nl + nd && !f->bad) {
                int s = symbol(f, &lit), n = 1, v = s;
                if (s == 16) { if (!i) { f->bad = 1; return; } v = len[i - 1]; n = 3 + (int)take(f, 2); }
                else if (s == 17) { v = 0; n = 3 + (int)take(f, 3); }
                else if (s == 18) { v = 0; n = 11 + (int)take(f, 7); }
                if (s < 0 || i + n > nl + nd) { f->bad = 1; return; }
                while (n--) len[i++] = (uint8_t)v;
            }
            Tree l2; grow_tree(&l2, len, nl); grow_tree(&dist, len + nl, nd); lit = l2;
        } else { f->bad = 1; return; }
        while (!f->bad) {
            int s = symbol(f, &lit);
            if (s < 0) return;
            if (s < 256) { put(f, (uint8_t)s); continue; }
            if (s == 256) break;
            if ((s -= 257) > 28) { f->bad = 1; return; }
            size_t n = LB[s] + take(f, LX[s]);
            int d = symbol(f, &dist);
            if (d < 0 || d > 29) { f->bad = 1; return; }
            size_t back = DB[d] + take(f, DX[d]);
            if (back > f->len) { f->bad = 1; return; }
            while (n-- && !f->bad) put(f, f->out[f->len - back]);
        }
    }
}
static uint8_t *unpacked(int part, size_t *n) {
    char p[1200];
    if (!vein_ear_file(part, p, sizeof p)) return NULL;
#ifdef _WIN32
    wchar_t *w = to_wide(p); FILE *f = w ? _wfopen(w, L"rb") : NULL; free(w);
#else
    FILE *f = fopen(p, "rb");
#endif
    if (!f) return NULL;
    fseek(f, 0, SEEK_END); long all = ftell(f); fseek(f, 0, SEEK_SET);
    uint8_t *b = all > 18 && all < 268435456 ? malloc((size_t)all) : NULL, *out = NULL;
    if (b && fread(b, 1, (size_t)all, f) == (size_t)all && b[0] == 31 && b[1] == 139 && b[2] == 8) {
        size_t at = 10, end = (size_t)all - 8;
        if (b[3] & 4) at += 2 + (size_t)(b[10] | b[11] << 8);
        for (int k = 8; k <= 16; k *= 2) if (b[3] & k) { while (at < end && b[at]) at++; at++; }
        if (b[3] & 2) at += 2;
        uint32_t size; memcpy(&size, b + all - 4, 4);
        if (at < end && size < 536870912 && (out = malloc(size ? size : 1))) {
            Flate z = { .in = b, .n = end, .at = at, .out = out, .cap = size };
            inflate(&z);
            if (z.bad || z.len != size) { free(out); out = NULL; }
            *n = size;
        }
    }
    free(b); fclose(f);
    return out;
}

// ---- the microphone: 16,000 numbers a second, one channel

#ifdef _WIN32
enum { BUFFERS = 24 };
static HWAVEIN g_wave; static WAVEHDR g_wh[BUFFERS]; static short g_wb[BUFFERS][CHUNK]; static int g_wi; static HANDLE g_we;
static int mic_open(void) {
    WAVEFORMATEX f = { .wFormatTag = WAVE_FORMAT_PCM, .nChannels = 1, .nSamplesPerSec = RATE, .wBitsPerSample = 16, .nBlockAlign = 2, .nAvgBytesPerSec = RATE * 2 };
    if (!g_we) g_we = CreateEventW(NULL, FALSE, FALSE, NULL);
    MMRESULT r = waveInOpen(&g_wave, WAVE_MAPPER, &f, (DWORD_PTR)g_we, 0, CALLBACK_EVENT);
    if (r != MMSYSERR_NOERROR) { g_wave = NULL; return r == MMSYSERR_ALLOCATED || waveInGetNumDevs() == 0 ? NO_MIC : NOT_ALLOWED; }
    g_wi = 0;
    for (int i = 0; i < BUFFERS; i++) {
        g_wh[i] = (WAVEHDR){ .lpData = (LPSTR)g_wb[i], .dwBufferLength = sizeof g_wb[i] };
        waveInPrepareHeader(g_wave, &g_wh[i], sizeof g_wh[i]); waveInAddBuffer(g_wave, &g_wh[i], sizeof g_wh[i]);
    }
    return waveInStart(g_wave) == MMSYSERR_NOERROR ? LISTENING : NO_MIC;
}
static int mic_read(float *out) { // numbers read, 0 for none yet, -1 when the microphone is gone
    WAVEHDR *h = &g_wh[g_wi];
    if (!(h->dwFlags & WHDR_DONE)) { WaitForSingleObject(g_we, 60); if (!(h->dwFlags & WHDR_DONE)) return 0; }
    int n = (int)(h->dwBytesRecorded / 2);
    for (int i = 0; i < n; i++) out[i] = (float)g_wb[g_wi][i] / 32768.0f;
    h->dwFlags &= ~(DWORD)WHDR_DONE;
    if (waveInAddBuffer(g_wave, h, sizeof *h) != MMSYSERR_NOERROR) return -1;
    g_wi = (g_wi + 1) % BUFFERS;
    return n;
}
static void mic_close(void) {
    if (!g_wave) return;
    waveInReset(g_wave);
    for (int i = 0; i < BUFFERS; i++) waveInUnprepareHeader(g_wave, &g_wh[i], sizeof g_wh[i]);
    waveInClose(g_wave); g_wave = NULL;
}
// 1 while Ctrl, Shift and Space are down and Vein, or a page inside it, is in front.
int32_t vein_ear_key(void) { return GetAsyncKeyState(VK_CONTROL) < 0 && GetAsyncKeyState(VK_SHIFT) < 0 && GetAsyncKeyState(VK_SPACE) < 0; }
static int cores(void) { SYSTEM_INFO s; GetSystemInfo(&s); return (int)s.dwNumberOfProcessors; }
#elif defined __APPLE__
int mic_open(void); int mic_read(float *out); void mic_close(void); int cores(void); // ear_mac.m
#else
#include <poll.h>
#include <signal.h>
#include <sys/wait.h>
static pid_t g_rec; static int g_pipe = -1;
static int mic_open(void) {
    int io[2]; if (pipe(io)) return NO_MIC;
    if (!(g_rec = fork())) {
        dup2(io[1], 1); close(io[0]); close(io[1]);
        execlp("arecord", "arecord", "-q", "-t", "raw", "-f", "S16_LE", "-c", "1", "-r", "16000", (char *)NULL); _exit(127);
    }
    close(io[1]); g_pipe = io[0];
    return g_rec > 0 ? LISTENING : NO_MIC;
}
static int mic_read(float *out) {
    static short b[CHUNK]; size_t n = 0;
    struct pollfd p = { g_pipe, POLLIN, 0 };
    if (poll(&p, 1, 60) == 0) return 0;
    while (n < sizeof b) { ssize_t r = read(g_pipe, (char *)b + n, sizeof b - n); if (r <= 0) break; n += (size_t)r; }
    for (size_t i = 0; i < n / 2; i++) out[i] = (float)b[i] / 32768.0f;
    return n ? (int)(n / 2) : -1;
}
static void mic_close(void) { if (g_pipe >= 0) close(g_pipe); if (g_rec > 0) { kill(g_rec, SIGKILL); waitpid(g_rec, NULL, 0); } g_rec = 0; g_pipe = -1; }
int32_t vein_ear_key(void) { return 0; }
static int cores(void) { return (int)sysconf(_SC_NPROCESSORS_ONLN); }
#endif

// ---- listening

static void heard(const char *json) {
    size_t n = json ? strlen(json) : 0;
    if (n < 3) return; // "[]"
    lock_on(&g_lock);
    if (g_heard_n + n + 1 < HEARD) { memcpy(g_heard + g_heard_n, json, n); g_heard_n += n; g_heard[g_heard_n++] = '\n'; }
    lock_off(&g_lock);
}

THREAD listen_work(void *arg) {
    (void)arg;
    Models *m = NULL; uint64_t idle = now_ms();
    static float pcm[CHUNK];
    for (;;) {
        if (!g_want) {
            // The model stays warm for a while, then gives its 100 MB back.
            lock_on(&g_lock);
            int leave = !g_want && now_ms() - idle > 120000;
            if (leave) g_thread = 0;
            lock_off(&g_lock);
            if (leave) break;
            nap(30); continue;
        }
        // The microphone opens first, so words said while the model wakes are not lost: they wait in its buffers.
        int st = mic_open();
        if (st == LISTENING && !m) {
            char err[256]; size_t an = 0, vn = 0;
            uint8_t *asr = unpacked(0, &an), *vad = unpacked(1, &vn);
            if (asr && vad) m = T.load(asr, an, vad, vn, err, sizeof err);
            free(asr); free(vad);
            if (m) { int c = cores() / 2; T.threads(m, (uint32_t)(c < 1 ? 1 : c > 4 ? 4 : c)); } else st = BROKEN;
        }
        Session *s = NULL;
        if (st == LISTENING) {
            s = T.begin(m, "en", NULL, 0, 0, NULL, 0);
            if (!s) st = BROKEN;
        }
        if (s) {
            char words[sizeof g_words];
            lock_on(&g_lock); memcpy(words, g_words, sizeof words); lock_off(&g_lock);
            if (words[0]) T.context(s, words, NULL, NULL, 2.5f);
            if (g_want == 1) g_state = LISTENING;
            uint64_t from = now_ms();
            while (g_want == 1) {
                int n = mic_read(pcm);
                if (n < 0) { if (now_ms() - from < 300) st = NO_MIC; break; }
                if (!n) continue;
                float sum = 0; for (int i = 0; i < n; i++) sum += pcm[i] * pcm[i];
                g_level = sqrtf(sum / (float)n);
                heard(T.push(s, pcm, (size_t)n));
            }
            if (g_want != 3 && st == LISTENING) {
                g_state = FINISHING;
                // What was said just before the key came up is still in the last buffer.
                for (int i = 0, n; i < 3 && (n = mic_read(pcm)) >= 0; i++) if (n) heard(T.push(s, pcm, (size_t)n));
            }
            mic_close();
            if (g_want != 3) heard(T.finish(s));
            T.end(s);
        } else mic_close();
        g_level = 0;
        lock_on(&g_lock); g_want = 0; g_state = st == LISTENING ? OFF : st; lock_off(&g_lock);
        idle = now_ms();
    }
    if (m) T.drop(m);
    return 0;
}

int32_t vein_ear_state(void) {
    init();
    if (g_state != OFF) return g_state;
    if (!library()) return NO_LIBRARY;
    char p[1200];
    return vein_ear_file(0, p, sizeof p) && vein_ear_file(1, p, sizeof p) ? OFF : NO_MODEL;
}

// Starts listening. `words` are names to expect, so "YouTube" is not heard as "your tube".
int32_t vein_ear_start(const uint8_t *words, size_t n) {
    g_state = g_state > FINISHING ? OFF : g_state;
    if (vein_ear_state() != OFF || g_want) return 0;
    lock_on(&g_lock);
    if (n >= sizeof g_words) n = 0;
    memcpy(g_words, words, n); g_words[n] = 0;
    g_heard_n = 0; g_state = WAKING; g_want = 1;
    int go = !g_thread; g_thread = 1;
    lock_off(&g_lock);
    if (!go) return 1;
#ifdef _WIN32
    uintptr_t t = _beginthreadex(NULL, 0, listen_work, NULL, 0, NULL); if (t) { CloseHandle((HANDLE)t); return 1; }
#else
    pthread_t t; if (pthread_create(&t, NULL, listen_work, NULL) == 0) { pthread_detach(t); return 1; }
#endif
    g_thread = 0; g_want = 0; g_state = BROKEN;
    return 0;
}

// Stops the microphone. 1 keeps what was said, 0 throws it away.
void vein_ear_stop(uint32_t keep) {
    if (!g_init) return;
    lock_on(&g_lock);
    if (g_want) g_want = keep ? 2 : 3;
    if (!keep) g_heard_n = 0;
    lock_off(&g_lock);
}

// Whole lines of what was heard since the last call.
uint64_t vein_ear_next(uint8_t *out, size_t cap) {
    init();
    lock_on(&g_lock);
    size_t n = g_heard_n <= cap ? g_heard_n : 0;
    memcpy(out, g_heard, n); g_heard_n = 0;
    lock_off(&g_lock);
    return n;
}
float vein_ear_level(void) { return g_level; }
