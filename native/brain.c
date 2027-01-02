// The two optional models. Each runs in its own hidden helper process (llama.cpp's server), which
// only this computer can reach and which needs a key made fresh at each start. Everything slow
// happens on threads here, so the window never waits: questions go in with an id, answers come out.
#ifndef _WIN32
#define _GNU_SOURCE
#endif
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef _WIN32
#include <winsock2.h>
#include <windows.h>
#include <bcrypt.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shellapi.h>
#include <process.h>
#include <sddl.h>
typedef CRITICAL_SECTION Lock;
#define lock_init InitializeCriticalSection
#define lock_on EnterCriticalSection
#define lock_off LeaveCriticalSection
#define nap(ms) Sleep(ms)
#define THREAD static unsigned __stdcall
typedef unsigned (__stdcall *Work)(void *);
static int thread_go(Work f, void *p) { uintptr_t t = _beginthreadex(NULL, 0, f, p, 0, NULL); if (t) CloseHandle((HANDLE)t); return t != 0; }
#define SEP "\\"
#else
#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <pwd.h>
#include <signal.h>
#include <sys/file.h>
#ifdef __APPLE__
#include <sys/event.h>
uint8_t *vein_mac_small(const char *path, uint32_t side, int icon);
uint8_t *vein_mac_still(const char *path, size_t *n);
uint64_t vein_mac_free_memory(void);
#else
#include <sys/prctl.h>
#endif
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/wait.h>
#include <unistd.h>
typedef pthread_mutex_t Lock;
#define lock_init(l) pthread_mutex_init(l, NULL)
#define lock_on pthread_mutex_lock
#define lock_off pthread_mutex_unlock
#define nap(ms) usleep((ms) * 1000)
#define THREAD static void *
typedef void *(*Work)(void *);
static int thread_go(Work f, void *p) { pthread_t t; int ok = pthread_create(&t, NULL, f, p) == 0; if (ok) pthread_detach(t); return ok; }
typedef int SOCKET;
#define INVALID_SOCKET (-1)
#define closesocket close
#define SEP "/"
#endif

enum { MISSING = 0, OFF = 1, STARTING = 2, READY = 3, BROKEN = 4, NO_RUNTIME = 5 };
enum { NO_MEDIA = 0, PICTURE = 1, STILL = 2, SOUND = 3 };
enum { QUEUE = 32, BIG_PICTURE = 1500000 };

typedef struct { const char *name; uint64_t size; const char *sha, *url; } Part;
#define HF "https://huggingface.co/"
static const Part PARTS[] = {
    { "seek.gguf", 309855456, "2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135", HF "ggml-org/embeddinggemma-2-GGUF/resolve/6ea3e3a309d12a4779cfda98b8c19800d2d5da71/embeddinggemma-2-Q8_0.gguf" },
    { "seek-media.gguf", 554821056, "0531309472a6bc6f4b146c3736eee7795ec9db1903c25490d3c937490cef6dd8", HF "ggml-org/embeddinggemma-2-GGUF/resolve/6ea3e3a309d12a4779cfda98b8c19800d2d5da71/mmproj-embeddinggemma-2-Q8_0.gguf" },
    { "decide.gguf", 1099636928, "cffbc50726df43a4e398253e160e3ea1f36ae9c8707082eabe1744016f97220a", HF "LiquidAI/d1-2B-GGUF/resolve/929bede74eacc1f46df9785207e979717818c639/d1-2B-Q4_K_M.gguf" },
    { "decide-media.gguf", 203031872, "577bf3ff355e0d68c3c6e06897e4aa3554b371114e063aabc8c8839fc2f3eecc", HF "LiquidAI/d1-2B-GGUF/resolve/929bede74eacc1f46df9785207e979717818c639/mmproj-d1-2B-Q8_0.gguf" },
#ifdef __APPLE__
    { "engine.tar.gz", 17993517, "5e0b0e6a28b22e19a813bb3a9ecc808d02f932882c24909fb0f665f89da9f3af", "https://github.com/ggml-org/llama.cpp/releases/download/b13844/llama-b13844-bin-macos-arm64.tar.gz" },
#else
    { "engine.zip", 31257280, "c6d1879e9a408fc00db48ab6059a3d40fab4e6b6939f051e049366747f611ad0", "https://github.com/ggml-org/llama.cpp/releases/download/b13844/llama-b13844-bin-win-vulkan-x64.zip" },
#endif
};
#define PART_N ((int)(sizeof PARTS / sizeof *PARTS))

typedef struct { uint64_t id; int media; char *path, *head, *file, *tail; } Ask;
typedef struct Answer { struct Answer *next; uint64_t id; int which; size_t n; char *text; } Answer;
typedef struct {
    volatile int state, wanted, port, running;
    char mark[96];
    Ask q[QUEUE]; int head, count;
#ifdef _WIN32
    HANDLE proc;
#else
    pid_t proc;
#endif
} Brain;

static Brain g_brain[2];
static Lock g_lock;
static int g_init;
static char g_dir[1024], g_key[40];
static Answer *g_first, *g_last;
static volatile int g_fetch, g_fetch_stop;

// ---- small tools

static char *copy_n(const uint8_t *p, size_t n) { char *s = malloc(n + 1); if (s) { if (n) memcpy(s, p, n); s[n] = 0; } return s; }

#ifdef _WIN32
static wchar_t *to_wide(const char *s) {
    int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
    wchar_t *w = malloc((size_t)(n + 1) * sizeof *w);
    if (w) MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n);
    return w;
}
static FILE *open_file(const char *p, const wchar_t *how) { wchar_t *w = to_wide(p); FILE *f = w ? _wfopen(w, how) : NULL; free(w); return f; }
#define OPEN_READ(p) open_file(p, L"rb")
static uint64_t size_of(const char *p) {
    WIN32_FILE_ATTRIBUTE_DATA d; wchar_t *w = to_wide(p);
    int ok = w && GetFileAttributesExW(w, GetFileExInfoStandard, &d); free(w);
    return ok && !(d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) ? ((uint64_t)d.nFileSizeHigh << 32) | d.nFileSizeLow : 0;
}
static void make_dir(const char *p) { wchar_t *w = to_wide(p); if (w) CreateDirectoryW(w, NULL); free(w); }
static int move_file(const char *a, const char *b) { wchar_t *x = to_wide(a), *y = to_wide(b); int ok = x && y && MoveFileExW(x, y, MOVEFILE_REPLACE_EXISTING); free(x); free(y); return ok; }
static void drop_file(const char *a) { wchar_t *x = to_wide(a); if (x) DeleteFileW(x); free(x); }
static uint64_t room(void) { ULARGE_INTEGER f = { 0 }; wchar_t *w = to_wide(g_dir); if (w) GetDiskFreeSpaceExW(w, &f, NULL, NULL); free(w); return f.QuadPart; }
static void random_bytes(uint8_t *b, size_t n) { BCryptGenRandom(NULL, b, (ULONG)n, BCRYPT_USE_SYSTEM_PREFERRED_RNG); }
#else
#define OPEN_READ(p) fopen(p, "rb")
static uint64_t size_of(const char *p) { struct stat s; return stat(p, &s) == 0 && S_ISREG(s.st_mode) ? (uint64_t)s.st_size : 0; }
static void make_dir(const char *p) { mkdir(p, 0700); }
static int move_file(const char *a, const char *b) { return rename(a, b) == 0; }
static void drop_file(const char *a) { unlink(a); }
static uint64_t room(void) { struct statvfs s; return statvfs(g_dir, &s) == 0 ? (uint64_t)s.f_bavail * s.f_frsize : 0; }
static void random_bytes(uint8_t *b, size_t n) { int f = open("/dev/urandom", O_RDONLY); if (f >= 0) { ssize_t r = read(f, b, n); (void)r; close(f); } }
#endif

static void init(void) {
    if (g_init) return;
    g_init = 1;
    lock_init(&g_lock);
    const char *own = getenv("VEIN_BRAIN");
#ifdef _WIN32
    WSADATA wsa; WSAStartup(MAKEWORD(2, 2), &wsa);
    PWSTR base = NULL;
    if (own) snprintf(g_dir, sizeof g_dir, "%s", own);
    else if (SUCCEEDED(SHGetKnownFolderPath(&FOLDERID_LocalAppData, 0, NULL, &base))) {
        char b[900]; WideCharToMultiByte(CP_UTF8, 0, base, -1, b, sizeof b, NULL, NULL);
        snprintf(g_dir, sizeof g_dir, "%s\\Vein", b); make_dir(g_dir);
        snprintf(g_dir, sizeof g_dir, "%s\\Vein\\models", b);
    }
    CoTaskMemFree(base);
#else
    if (own) snprintf(g_dir, sizeof g_dir, "%s", own);
    else {
        const char *h = getenv("HOME"); if (!h) h = "/tmp";
#ifdef __APPLE__
        snprintf(g_dir, sizeof g_dir, "%s/Library/Application Support/Vein", h); make_dir(g_dir);
        snprintf(g_dir, sizeof g_dir, "%s/Library/Application Support/Vein/models", h);
#else
        snprintf(g_dir, sizeof g_dir, "%s/.vein-models", h);
#endif
    }
#endif
    make_dir(g_dir);
    uint8_t r[16]; random_bytes(r, 16);
    for (int i = 0; i < 16; i++) snprintf(g_key + i * 2, 3, "%02x", r[i]);
}

static void in_dir(char *out, size_t n, const char *leaf) { snprintf(out, n, "%s" SEP "%s", g_dir, leaf); }

static int engine_path(char *out, size_t n) {
#ifdef _WIN32
    in_dir(out, n, "engine\\llama-server.exe");
#else
    in_dir(out, n, "engine/llama-server");
#endif
    return size_of(out) > 0;
}

static int part_here(int i) { char p[1200]; in_dir(p, sizeof p, PARTS[i].name); return size_of(p) == PARTS[i].size; }
static int installed(int which) { char e[1200]; return engine_path(e, sizeof e) && part_here(which * 2) && part_here(which * 2 + 1); }

// ---- running a hidden program

#ifdef _WIN32
static HANDLE g_job;
static void add_arg(wchar_t *cmd, size_t cap, const char *a) {
    wchar_t *w = to_wide(a); if (!w) return;
    size_t at = wcslen(cmd);
    if (at + wcslen(w) + 4 < cap) { if (at) cmd[at++] = L' '; cmd[at++] = L'"'; wcscpy(cmd + at, w); at = wcslen(cmd); cmd[at++] = L'"'; cmd[at] = 0; }
    free(w);
}
static HANDLE run(const char **argv) {
    static wchar_t cmd[8192]; // one caller at a time: held under g_lock
    cmd[0] = 0;
    for (int i = 0; argv[i]; i++) add_arg(cmd, 8192, argv[i]);
    if (!g_job) {
        g_job = CreateJobObjectW(NULL, NULL);
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION li = { 0 };
        li.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(g_job, JobObjectExtendedLimitInformation, &li, sizeof li);
    }
    STARTUPINFOW si = { .cb = sizeof si }; PROCESS_INFORMATION pi = { 0 };
    if (!CreateProcessW(NULL, cmd, NULL, NULL, FALSE, CREATE_NO_WINDOW | CREATE_SUSPENDED | BELOW_NORMAL_PRIORITY_CLASS, NULL, NULL, &si, &pi)) return NULL;
    AssignProcessToJobObject(g_job, pi.hProcess); // ends with Vein, even after a crash
    ResumeThread(pi.hThread); CloseHandle(pi.hThread);
    return pi.hProcess;
}
static int over(HANDLE p, int *code) { DWORD c = 1; if (WaitForSingleObject(p, 0) == WAIT_TIMEOUT) return 0; GetExitCodeProcess(p, &c); *code = (int)c; return 1; }
static void end_run(HANDLE p) { if (p) { TerminateProcess(p, 1); CloseHandle(p); } }
typedef HANDLE Proc;
#else
#ifdef __APPLE__
// macOS has no way to ask that a helper end with its parent, so a small process stands between them
// and watches both. It leads a group of its own, and ending the group ends the helper too.
static pid_t run(const char **argv) {
    pid_t me = getpid(), p = fork();
    if (p == 0) {
        setpgid(0, 0);
        int n = open("/dev/null", O_RDWR); if (n >= 0) { dup2(n, 0); dup2(n, 1); dup2(n, 2); }
        pid_t kid = fork();
        if (kid == 0) { execvp(argv[0], (char *const *)argv); _exit(127); }
        if (kid < 0) _exit(1);
        int q = kqueue(), s = 0;
        struct kevent on[2], got;
        EV_SET(&on[0], me, EVFILT_PROC, EV_ADD, NOTE_EXIT, 0, NULL);
        EV_SET(&on[1], kid, EVFILT_PROC, EV_ADD, NOTE_EXIT, 0, NULL);
        // One at a time: a process already gone makes its own line fail, which counts as its end.
        int parent = q >= 0 && kevent(q, &on[0], 1, NULL, 0, NULL) == 0 && getppid() == me;
        int alive = parent && kevent(q, &on[1], 1, NULL, 0, NULL) == 0;
        if (alive) while (kevent(q, NULL, 0, &got, 1, NULL) < 0 && errno == EINTR) {}
        if (!parent || (alive && got.ident == (uintptr_t)me)) kill(kid, SIGKILL);
        waitpid(kid, &s, 0);
        _exit(WIFEXITED(s) ? WEXITSTATUS(s) : 1);
    }
    if (p > 0) setpgid(p, p);
    return p > 0 ? p : 0;
}
static void end_run(pid_t p) { if (p) { kill(-p, SIGKILL); waitpid(p, NULL, 0); } }
#else
static pid_t run(const char **argv) {
    pid_t me = getpid(), p = fork();
    if (p == 0) {
        prctl(PR_SET_PDEATHSIG, SIGKILL);
        if (getppid() != me) _exit(1);
        int n = open("/dev/null", O_RDWR); if (n >= 0) { dup2(n, 0); dup2(n, 1); dup2(n, 2); }
        execvp(argv[0], (char *const *)argv); _exit(127);
    }
    return p > 0 ? p : 0;
}
static void end_run(pid_t p) { if (p) { kill(p, SIGKILL); waitpid(p, NULL, 0); } }
#endif
static int over(pid_t p, int *code) { int s = 0; if (waitpid(p, &s, WNOHANG) == 0) return 0; *code = WIFEXITED(s) ? WEXITSTATUS(s) : 1; return 1; }
typedef pid_t Proc;
#endif

// ---- talking to a helper

static int free_port(void) {
    SOCKET s = socket(AF_INET, SOCK_STREAM, 0);
    if (s == INVALID_SOCKET) return 0;
    struct sockaddr_in a = { .sin_family = AF_INET };
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int n = sizeof a, port = 0;
    if (bind(s, (struct sockaddr *)&a, sizeof a) == 0 && getsockname(s, (struct sockaddr *)&a, (void *)&n) == 0) port = ntohs(a.sin_port);
    closesocket(s);
    return port;
}

// The body of the answer, or NULL. `ok` is 1 for status 200.
static char *talk(int port, const char *verb, const char *path, const char *body, size_t body_n, size_t *out_n, int *ok) {
    *ok = 0; *out_n = 0;
    SOCKET s = socket(AF_INET, SOCK_STREAM, 0);
    if (s == INVALID_SOCKET) return NULL;
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons((uint16_t)port) };
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    char *buf = NULL; size_t n = 0, cap = 0;
    if (connect(s, (struct sockaddr *)&a, sizeof a) != 0) goto done;
    char head[512];
    int hn = snprintf(head, sizeof head, "%s %s HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer %s\r\nContent-Type: application/json\r\nContent-Length: %zu\r\nConnection: close\r\n\r\n", verb, path, g_key, body_n);
    if (send(s, head, hn, 0) != hn) goto done;
    for (size_t at = 0; at < body_n;) {
        size_t want = body_n - at > 262144 ? 262144 : body_n - at;
        long w = send(s, body + at, (int)want, 0);
        if (w <= 0) goto done;
        at += (size_t)w;
    }
    for (;;) {
        if (n + 65537 > cap) { cap = cap ? cap * 2 : 131072; char *b = realloc(buf, cap); if (!b) { free(buf); buf = NULL; goto done; } buf = b; }
        long r = recv(s, buf + n, 65536, 0);
        if (r <= 0) break;
        n += (size_t)r;
        if (n > 33554432) break;
    }
    if (buf) buf[n] = 0;
done:
    closesocket(s);
    if (!buf) return NULL;
    char *split = strstr(buf, "\r\n\r\n");
    if (!split) { free(buf); return NULL; }
    *ok = strstr(buf, " 200 ") != NULL && strstr(buf, " 200 ") < split;
    split += 4; n -= (size_t)(split - buf);
    memmove(buf, split, n + 1);
    *out_n = n;
    return buf;
}

// ---- reading media

static uint8_t *read_file(const char *path, size_t most, size_t *n) {
    *n = 0;
    FILE *f = OPEN_READ(path);
    if (!f) return NULL;
    uint8_t *b = malloc(most);
    if (b) *n = fread(b, 1, most, f);
    fclose(f);
    if (b && !*n) { free(b); b = NULL; }
    return b;
}

#ifdef _WIN32
// Windows' own picture of a file, which covers films and photo formats the models cannot read.
static uint8_t *still_of(const char *path, size_t *n) {
    *n = 0;
    uint8_t *out = NULL;
    IShellItemImageFactory *f = NULL; HBITMAP h = NULL; wchar_t *w = to_wide(path);
    SIZE want = { 768, 768 };
    if (w && SUCCEEDED(SHCreateItemFromParsingName(w, NULL, &IID_IShellItemImageFactory, (void **)&f))) {
        if (SUCCEEDED(IShellItemImageFactory_GetImage(f, want, SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK, &h))) {
            BITMAP bm;
            if (GetObjectW(h, sizeof bm, &bm) && bm.bmWidth > 0 && bm.bmHeight != 0) {
                int bw = bm.bmWidth, bh = abs(bm.bmHeight), row = (bw * 3 + 3) & ~3;
                size_t size = 54 + (size_t)row * (size_t)bh;
                BITMAPINFO bi = { .bmiHeader = { .biSize = sizeof(BITMAPINFOHEADER), .biWidth = bw, .biHeight = bh, .biPlanes = 1, .biBitCount = 24, .biSizeImage = (DWORD)(row * bh) } };
                out = calloc(1, size);
                HDC dc = GetDC(NULL);
                if (out && GetDIBits(dc, h, 0, (UINT)bh, out + 54, &bi, DIB_RGB_COLORS)) {
                    uint32_t s = (uint32_t)size, at = 54;
                    out[0] = 'B'; out[1] = 'M'; memcpy(out + 2, &s, 4); memcpy(out + 10, &at, 4); memcpy(out + 14, &bi.bmiHeader, 40);
                    *n = size;
                } else { free(out); out = NULL; }
                ReleaseDC(NULL, dc);
            }
            DeleteObject(h);
        }
        IShellItemImageFactory_Release(f);
    }
    free(w);
    return out;
}
#elif defined __APPLE__
static uint8_t *still_of(const char *path, size_t *n) { return vein_mac_still(path, n); }
#else
static uint8_t *still_of(const char *path, size_t *n) {
    *n = 0;
    int io[2];
    if (pipe(io) != 0) return NULL;
    pid_t p = fork();
    if (p == 0) {
        dup2(io[1], 1); close(io[0]); int z = open("/dev/null", O_RDWR); dup2(z, 0); dup2(z, 2);
        execlp("ffmpeg", "ffmpeg", "-ss", "1", "-i", path, "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-", (char *)NULL); _exit(127);
    }
    close(io[1]);
    uint8_t *b = malloc(8388608);
    for (ssize_t r; b && *n < 8388608 && (r = read(io[0], b + *n, 8388608 - *n)) > 0;) *n += (size_t)r;
    close(io[0]);
    if (p > 0) waitpid(p, NULL, 0);
    if (b && !*n) { free(b); b = NULL; }
    return b;
}
#endif

static char *put(char *o, const char *s) { size_t n = strlen(s); memcpy(o, s, n); return o + n; }

// head + the file in base64 + tail. `@MARK@` in head becomes the helper's own marker.
static char *body_of(const Brain *b, const Ask *a, size_t *n) {
    uint8_t *raw = NULL; size_t rn = 0;
    // Large photos go in as Windows' smaller copy: far quicker, and turned the right way up.
    if (a->media == PICTURE && size_of(a->file) < BIG_PICTURE) raw = read_file(a->file, BIG_PICTURE, &rn);
    if (a->media == PICTURE && !raw) raw = still_of(a->file, &rn);
    // The start of a recording is enough to know what it is, and keeps the question small.
    if (a->media == SOUND) raw = read_file(a->file, strstr(a->file, ".wav") || strstr(a->file, ".WAV") ? 5000000 : 700000, &rn);
    if (a->media == STILL) raw = still_of(a->file, &rn);
    if (a->media != NO_MEDIA && !raw) return NULL;
    char *o = malloc(strlen(a->head) + strlen(a->tail) + sizeof b->mark + rn / 3 * 4 + 16), *w = o;
    if (!o) { free(raw); return NULL; }
    const char *m = strstr(a->head, "@MARK@");
    if (m) { memcpy(w, a->head, (size_t)(m - a->head)); w += m - a->head; w = put(w, b->mark); w = put(w, m + 6); } else w = put(w, a->head);
    static const char T[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (size_t i = 0; i < rn; i += 3) {
        uint32_t v = (uint32_t)raw[i] << 16 | (i + 1 < rn ? (uint32_t)raw[i + 1] << 8 : 0) | (i + 2 < rn ? raw[i + 2] : 0);
        *w++ = T[v >> 18]; *w++ = T[v >> 12 & 63]; *w++ = i + 1 < rn ? T[v >> 6 & 63] : '='; *w++ = i + 2 < rn ? T[v & 63] : '=';
    }
    w = put(w, a->tail); *w = 0;
    free(raw);
    *n = (size_t)(w - o);
    return o;
}

static void drop_ask(Ask *a) { free(a->path); free(a->head); free(a->file); free(a->tail); memset(a, 0, sizeof *a); }

static void answer(int which, uint64_t id, char *text, size_t n) {
    Answer *a = calloc(1, sizeof *a);
    if (!a) { free(text); return; }
    a->which = which; a->id = id; a->text = text; a->n = n;
    lock_on(&g_lock);
    if (g_last) g_last->next = a; else g_first = a;
    g_last = a;
    lock_off(&g_lock);
}

THREAD brain_work(void *arg) {
    int which = (int)(intptr_t)arg;
    Brain *b = &g_brain[which];
    char exe[1200], model[1200], media[1200], port[16];
#ifdef _WIN32
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
#endif
    engine_path(exe, sizeof exe);
    in_dir(model, sizeof model, PARTS[which * 2].name);
    in_dir(media, sizeof media, PARTS[which * 2 + 1].name);
    int num = free_port(), ok = 0, code = 0; size_t n = 0;
    snprintf(port, sizeof port, "%d", num);
    const char *argv[] = { exe, "-m", model, "--mmproj", media, "--host", "127.0.0.1", "--port", port, "--api-key", g_key,
        "-c", "4096", "-b", "4096", "-ub", "4096", "-np", "1", which == 0 ? "--embeddings" : NULL, NULL };
    lock_on(&g_lock); Proc p = run(argv); b->proc = p; b->port = num; lock_off(&g_lock);
    int up = 0;
    for (int i = 0; p && i < 1200 && b->wanted; i++) {
        if (over(p, &code)) break;
        char *r = talk(num, "GET", "/health", "", 0, &n, &ok);
        free(r);
        if (ok) { up = 1; break; }
        nap(100);
    }
    if (up) {
        char *r = talk(num, "GET", "/props", "", 0, &n, &ok), *m = r ? strstr(r, "\"media_marker\":\"") : NULL;
        if (m) { m += 16; char *e = strchr(m, '"'); if (e && (size_t)(e - m) < sizeof b->mark) { memcpy(b->mark, m, (size_t)(e - m)); b->mark[e - m] = 0; } }
        free(r);
        b->state = READY;
    }
    while (up && b->wanted) {
        Ask a = { 0 };
        lock_on(&g_lock);
        if (b->count) { a = b->q[b->head]; b->head = (b->head + 1) % QUEUE; b->count--; }
        lock_off(&g_lock);
        if (!a.path) { if (over(p, &code)) { up = 0; break; } nap(15); continue; }
        size_t bn = 0, rn = 0; int good = 0;
        char *body = body_of(b, &a, &bn), *r = body ? talk(num, "POST", a.path, body, bn, &rn, &good) : NULL;
        free(body);
        if (!good) { free(r); r = NULL; rn = 0; }
        answer(which, a.id, r, rn);
        drop_ask(&a);
    }
    lock_on(&g_lock);
    end_run(p); b->proc = 0;
    b->state = up || !b->wanted ? OFF : BROKEN;
    b->running = 0;
    lock_off(&g_lock);
    // Whoever asked still needs to hear that no answer is coming.
    for (;;) {
        Ask a = { 0 };
        lock_on(&g_lock);
        if (b->count && !b->running) { a = b->q[b->head]; b->head = (b->head + 1) % QUEUE; b->count--; }
        lock_off(&g_lock);
        if (!a.path) break;
        answer(which, a.id, NULL, 0);
        drop_ask(&a);
    }
    return 0;
}

// ---- what the app calls

// The engine is built with Microsoft's compiler and needs its shared library, which most PCs have.
static int has_runtime(void) {
#ifdef _WIN32
    static int known = -1;
    if (known < 0) {
        HMODULE a = LoadLibraryExW(L"msvcp140.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32), b = LoadLibraryExW(L"vcruntime140_1.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
        known = a && b;
        if (a) FreeLibrary(a);
        if (b) FreeLibrary(b);
    }
    return known;
#else
    return 1;
#endif
}

// Megabytes of memory not in use.
uint64_t vein_free_memory(void) {
#ifdef _WIN32
    MEMORYSTATUSEX m = { .dwLength = sizeof m };
    return GlobalMemoryStatusEx(&m) ? m.ullAvailPhys >> 20 : 0;
#elif defined __APPLE__
    return vein_mac_free_memory();
#else
    unsigned long long kb = 0; char line[128];
    FILE *f = fopen("/proc/meminfo", "r");
    while (f && fgets(line, sizeof line, f)) if (sscanf(line, "MemAvailable: %llu", &kb) == 1) break;
    if (f) fclose(f);
    return kb >> 10;
#endif
}

int32_t vein_brain_state(uint32_t which) {
    init();
    if (which > 1) return MISSING;
    Brain *b = &g_brain[which];
    if (b->running || b->state == BROKEN) return b->state;
    if (!installed((int)which)) return MISSING;
    return has_runtime() ? OFF : NO_RUNTIME;
}

void vein_brain_wake(uint32_t which) {
    init();
    if (which > 1 || g_brain[which].running || !installed((int)which) || !has_runtime()) return;
    Brain *b = &g_brain[which];
    b->running = 1; b->wanted = 1; b->state = STARTING;
    if (!thread_go(brain_work, (void *)(intptr_t)which)) { b->running = 0; b->state = BROKEN; }
}

void vein_brain_rest(uint32_t which) { if (which < 2) g_brain[which].wanted = 0; }

int32_t vein_brain_ask(uint32_t which, uint64_t id, uint32_t media, const uint8_t *path, size_t path_n, const uint8_t *head, size_t head_n,
                       const uint8_t *file, size_t file_n, const uint8_t *tail, size_t tail_n) {
    init();
    if (which > 1) return 0;
    Brain *b = &g_brain[which];
    int32_t ok = 0;
    lock_on(&g_lock);
    if (b->running && b->wanted && b->count < QUEUE) {
        Ask a = { id, (int)media, copy_n(path, path_n), copy_n(head, head_n), copy_n(file, file_n), copy_n(tail, tail_n) };
        if (a.path && a.head && a.file && a.tail) {
            // Someone is waiting for a typed search; files can wait.
            if (id == 1) { b->head = (b->head + QUEUE - 1) % QUEUE; b->q[b->head] = a; } else b->q[(b->head + b->count) % QUEUE] = a;
            b->count++; ok = 1;
        } else drop_ask(&a);
    }
    lock_off(&g_lock);
    return ok;
}

// The next answer: 1 with its text (empty when the question failed), or 0 when there is none yet.
int32_t vein_brain_answer(uint32_t *which, uint64_t *id, uint64_t *len, uint8_t *out, size_t cap) {
    init();
    lock_on(&g_lock);
    Answer *a = g_first;
    if (a) { g_first = a->next; if (!g_first) g_last = NULL; }
    lock_off(&g_lock);
    if (!a) return 0;
    *which = (uint32_t)a->which; *id = a->id; *len = 0;
    if (a->text && a->n <= cap) { memcpy(out, a->text, a->n); *len = a->n; }
    free(a->text); free(a);
    return 1;
}

// ---- small pictures of files, made on their own thread

typedef struct Small { struct Small *next; char *path; uint32_t side, icon; uint8_t *rgba; } Small;
static Small *g_ask, *g_made;
static int g_drawing;

#ifdef _WIN32
uint8_t *vein_pdf_small(const wchar_t *path, int side);
// A program's icon taken from the file itself, for when the shell has no picture of it.
static uint8_t *file_icon(const wchar_t *path, int side) {
    HICON icon = NULL; UINT id; SHFILEINFOW info = { 0 }; uint8_t *out = NULL; void *px = NULL;
    if (PrivateExtractIconsW(path, 0, side, side, &icon, &id, 1, 0) != 1 || !icon) icon = SHGetFileInfoW(path, 0, &info, sizeof info, SHGFI_ICON | SHGFI_LARGEICON) ? info.hIcon : NULL;
    if (!icon) return NULL;
    BITMAPINFO bi = { .bmiHeader = { .biSize = sizeof(BITMAPINFOHEADER), .biWidth = side, .biHeight = -side, .biPlanes = 1, .biBitCount = 32 } };
    HDC dc = CreateCompatibleDC(NULL);
    HBITMAP b = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, &px, NULL, 0);
    if (dc && b && px && (out = malloc((size_t)side * side * 4))) {
        // On black and on white: what differs is how much shows through.
        HGDIOBJ was = SelectObject(dc, b);
        size_t n = (size_t)side * side * 4;
        memset(px, 0, n); DrawIconEx(dc, 0, 0, icon, side, side, 0, NULL, DI_NORMAL); GdiFlush(); memcpy(out, px, n);
        memset(px, 255, n); DrawIconEx(dc, 0, 0, icon, side, side, 0, NULL, DI_NORMAL); GdiFlush();
        for (size_t i = 0; i < n; i += 4) {
            const uint8_t *light = (const uint8_t *)px + i;
            int al = 255 - (light[1] - out[i + 1]), c[3] = { out[i + 2], out[i + 1], out[i] };
            al = al < 0 ? 0 : al > 255 ? 255 : al;
            for (int j = 0; j < 3; j++) { int v = al ? c[j] * 255 / al : 0; out[i + j] = (uint8_t)(v > 255 ? 255 : v); }
            out[i + 3] = (uint8_t)al;
        }
        SelectObject(dc, was);
    }
    if (b) DeleteObject(b);
    if (dc) DeleteDC(dc);
    DestroyIcon(icon);
    return out;
}

static uint8_t *draw_small(const Small *t) {
    uint8_t *out = NULL, *px = NULL;
    IShellItemImageFactory *f = NULL; HBITMAP h = NULL; wchar_t *w = to_wide(t->path);
    int side = (int)t->side; SIZE want = { side, side };
    if (w && SUCCEEDED(SHCreateItemFromParsingName(w, NULL, &IID_IShellItemImageFactory, (void **)&f))) {
        BITMAP bm;
        if (SUCCEEDED(IShellItemImageFactory_GetImage(f, want, t->icon ? SIIGBF_ICONONLY : SIIGBF_THUMBNAILONLY, &h)) && GetObjectW(h, sizeof bm, &bm)
            && bm.bmWidth > 1 && // some shells answer with an empty dot
               bm.bmWidth <= side && abs(bm.bmHeight) > 0 && abs(bm.bmHeight) <= side) {
            int bw = bm.bmWidth, bh = abs(bm.bmHeight), clear = 1;
            BITMAPINFO bi = { .bmiHeader = { .biSize = sizeof(BITMAPINFOHEADER), .biWidth = bw, .biHeight = -bh, .biPlanes = 1, .biBitCount = 32 } };
            HDC dc = GetDC(NULL);
            px = malloc((size_t)bw * bh * 4);
            out = calloc((size_t)side * side, 4);
            if (px && out && GetDIBits(dc, h, 0, (UINT)bh, px, &bi, DIB_RGB_COLORS)) {
                // Pictures without see-through parts come with that byte left at zero.
                for (size_t i = 3; i < (size_t)bw * bh * 4; i += 4) if (px[i]) { clear = 0; break; }
                for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) {
                    const uint8_t *p = px + ((size_t)y * bw + x) * 4;
                    uint8_t *q = out + ((size_t)(y + (side - bh) / 2) * side + x + (side - bw) / 2) * 4, al = clear ? 255 : p[3];
                    for (int c = 0; c < 3; c++) { int v = clear || !al ? p[2 - c] : p[2 - c] * 255 / al; q[c] = (uint8_t)(v > 255 ? 255 : v); }
                    q[3] = al;
                }
            } else { free(out); out = NULL; }
            ReleaseDC(NULL, dc);
        }
        if (h) DeleteObject(h);
        IShellItemImageFactory_Release(f);
    }
    if (!out && w && t->icon == 1) out = file_icon(w, side);
    // Windows makes no thumbnails of PDFs by itself, though it can draw their pages.
    if (!out && w && !t->icon && wcslen(w) > 4 && _wcsicmp(w + wcslen(w) - 4, L".pdf") == 0) out = vein_pdf_small(w, side);
    free(px); free(w);
    return out;
}
#elif defined __APPLE__
static uint8_t *draw_small(const Small *t) { return vein_mac_small(t->path, t->side, (int)t->icon); }
#else
static uint8_t *draw_small(const Small *t) {
    int io[2]; char filter[300]; size_t want = (size_t)t->side * t->side * 4, n = 0;
    if (t->icon || pipe(io) != 0) return NULL;
    snprintf(filter, sizeof filter, "scale=%u:%u:force_original_aspect_ratio=decrease,format=rgba,pad=%u:%u:(ow-iw)/2:(oh-ih)/2:color=black@0", t->side, t->side, t->side, t->side);
    pid_t p = fork();
    if (p == 0) {
        dup2(io[1], 1); close(io[0]); int z = open("/dev/null", O_RDWR); dup2(z, 0); dup2(z, 2);
        execlp("ffmpeg", "ffmpeg", "-i", t->path, "-vf", filter, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-", (char *)NULL); _exit(127);
    }
    close(io[1]);
    uint8_t *b = malloc(want);
    for (ssize_t r; b && n < want && (r = read(io[0], b + n, want - n)) > 0;) n += (size_t)r;
    close(io[0]);
    if (p > 0) waitpid(p, NULL, 0);
    if (n < want) { free(b); b = NULL; }
    return b;
}
#endif

// Whether a folder looks the way every folder does. Only the thread below asks.
static int plain_folder(const Small *t) {
    static struct { uint32_t side; uint8_t *rgba; } known[4];
    int i = 0;
    while (i < 4 && known[i].side && known[i].side != t->side) i++;
    if (i == 4) return 0;
    if (!known[i].side) {
        Small any = { .side = t->side, .icon = 1 };
#ifdef _WIN32
        wchar_t w[MAX_PATH]; char s[MAX_PATH * 3];
        if (!GetWindowsDirectoryW(w, MAX_PATH) || !WideCharToMultiByte(CP_UTF8, 0, w, -1, s, sizeof s, NULL, NULL)) return 0;
        any.path = s;
#else
        any.path = (char *)"/usr/share";
#endif
        known[i].side = t->side; known[i].rgba = draw_small(&any);
    }
    return known[i].rgba && !memcmp(known[i].rgba, t->rgba, (size_t)t->side * t->side * 4);
}

THREAD small_work(void *arg) {
    (void)arg;
#ifdef _WIN32
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
#endif
    for (;;) {
        lock_on(&g_lock);
        Small *t = g_ask;
        if (t) g_ask = t->next; else g_drawing = 0;
        lock_off(&g_lock);
        if (!t) break;
        t->rgba = t->icon == 2 ? NULL : draw_small(t); // 2: Vein draws this kind itself
        if (t->icon == 3 && t->rgba && plain_folder(t)) { free(t->rgba); t->rgba = NULL; } // 3: a folder, for an icon of its own only
        if (t->rgba) { // an empty picture is no picture
            size_t i = 0, all = (size_t)t->side * t->side;
            while (i < all && !t->rgba[i * 4 + 3]) i++;
            if (i == all) { free(t->rgba); t->rgba = NULL; }
        }
        lock_on(&g_lock); t->next = g_made; g_made = t; lock_off(&g_lock);
    }
#ifdef _WIN32
    CoUninitialize();
#endif
    return 0;
}

void vein_small_ask(const uint8_t *path, size_t n, uint32_t side, uint32_t icon) {
    init();
    Small *t = calloc(1, sizeof *t);
    if (!t) return;
    t->path = copy_n(path, n); t->side = side; t->icon = icon;
    if (!t->path) { free(t); return; }
    lock_on(&g_lock);
    t->next = g_ask; g_ask = t;   // newest first: that is what is on screen now
    int start = !g_drawing;
    g_drawing = 1;
    lock_off(&g_lock);
    if (start && !thread_go(small_work, NULL)) g_drawing = 0;
}

// A finished picture: 2 with pixels, 1 when the file has none, 0 when nothing is ready.
int32_t vein_small_take(uint8_t *path, size_t path_cap, uint64_t *path_n, uint32_t *side, uint8_t *out, size_t cap) {
    init();
    lock_on(&g_lock);
    Small *t = g_made;
    if (t) g_made = t->next;
    lock_off(&g_lock);
    if (!t) return 0;
    size_t n = strlen(t->path), px = (size_t)t->side * t->side * 4;
    int32_t got = 1;
    *side = t->side; *path_n = 0;
    if (n <= path_cap) { memcpy(path, t->path, n); *path_n = n; }
    if (t->rgba && px <= cap) { memcpy(out, t->rgba, px); got = 2; }
    free(t->path); free(t->rgba); free(t);
    return got;
}

// ---- fetching the models

typedef struct { uint32_t h[8]; uint64_t n; uint8_t b[64]; size_t at; } Sha;
static const uint32_t K[64] = {
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2 };
static uint32_t turn(uint32_t x, int n) { return x >> n | x << (32 - n); }
static void sha_block(Sha *s, const uint8_t *p) {
    uint32_t w[64], v[8];
    for (int i = 0; i < 16; i++) w[i] = (uint32_t)p[i * 4] << 24 | (uint32_t)p[i * 4 + 1] << 16 | (uint32_t)p[i * 4 + 2] << 8 | p[i * 4 + 3];
    for (int i = 16; i < 64; i++) w[i] = w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >> 3) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >> 10);
    memcpy(v, s->h, 32);
    for (int i = 0; i < 64; i++) {
        uint32_t a = v[7] + (turn(v[4], 6) ^ turn(v[4], 11) ^ turn(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + K[i] + w[i];
        uint32_t b = (turn(v[0], 2) ^ turn(v[0], 13) ^ turn(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
        memmove(v + 1, v, 28); v[4] += a; v[0] = a + b;
    }
    for (int i = 0; i < 8; i++) s->h[i] += v[i];
}
static void sha_add(Sha *s, const uint8_t *p, size_t n) {
    s->n += n;
    while (n) { size_t k = 64 - s->at < n ? 64 - s->at : n; memcpy(s->b + s->at, p, k); s->at += k; p += k; n -= k; if (s->at == 64) { sha_block(s, s->b); s->at = 0; } }
}
static int file_is(const char *path, const char *want) {
    Sha s = { .h = { 0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19 } };
    FILE *f = OPEN_READ(path); uint8_t *b = malloc(1048576);
    if (!f || !b) { if (f) fclose(f); free(b); return 0; }
    for (size_t n; (n = fread(b, 1, 1048576, f)) > 0;) sha_add(&s, b, n);
    fclose(f); free(b);
    uint64_t bits = s.n * 8; uint8_t end[72] = { 0x80 }; size_t pad = (s.at < 56 ? 56 : 120) - s.at;
    for (int i = 0; i < 8; i++) end[pad + (size_t)i] = (uint8_t)(bits >> (56 - i * 8));
    sha_add(&s, end, pad + 8);
    char hex[65]; for (int i = 0; i < 8; i++) snprintf(hex + i * 8, 9, "%08x", s.h[i]);
    return strcmp(hex, want) == 0;
}

// The system's own copy, never one that happens to sit in the current folder.
static void tool_path(char *out, size_t n, const char *name) {
#ifdef _WIN32
    wchar_t w[MAX_PATH]; char b[MAX_PATH * 3];
    GetSystemDirectoryW(w, MAX_PATH); WideCharToMultiByte(CP_UTF8, 0, w, -1, b, sizeof b, NULL, NULL);
    snprintf(out, n, "%s\\%s.exe", b, name);
#else
    snprintf(out, n, "/usr/bin/%s", name);
#endif
}

static int run_until(const char **argv, volatile int *stop) {
    lock_on(&g_lock); Proc p = run(argv); lock_off(&g_lock);
    int code = 1;
    if (!p) return 0;
    while (!over(p, &code)) { if (*stop) { end_run(p); return 0; } nap(100); }
#ifdef _WIN32
    CloseHandle(p);
#endif
    return code == 0;
}
static int run_and_wait(const char **argv) { return run_until(argv, &g_fetch_stop); }

THREAD fetch_work(void *arg) {
    (void)arg;
    char part[1300], whole[1200], dir[1200], exe[1200], curl[900], tar[900];
    tool_path(curl, sizeof curl, "curl"); tool_path(tar, sizeof tar, "tar");
    int state = 2;
    for (int i = 0; i < PART_N && state == 2; i++) {
        if (i == PART_N - 1 && engine_path(exe, sizeof exe)) break;
        in_dir(whole, sizeof whole, PARTS[i].name);
        if (size_of(whole) != PARTS[i].size) {
            snprintf(part, sizeof part, "%s.part", whole);
            // Picks up where a broken download stopped.
            const char *argv[] = { curl, "-L", "--fail", "--retry", "5", "-C", "-", "-o", part, PARTS[i].url, NULL };
            if (size_of(part) != PARTS[i].size && !run_and_wait(argv)) { state = g_fetch_stop ? 0 : 3; break; }
            if (!file_is(part, PARTS[i].sha)) { drop_file(part); state = 3; break; }
            if (!move_file(part, whole)) { state = 3; break; }
        }
        if (i == PART_N - 1) {
            in_dir(dir, sizeof dir, "engine"); make_dir(dir);
            const char *argv[] = { tar, "-xf", whole, "-C", dir,
#ifdef __APPLE__
                "--strip-components=1",
#endif
                NULL };
            if (!run_and_wait(argv) || !engine_path(exe, sizeof exe)) state = 3;
            else drop_file(whole);
        }
    }
    g_brain[0].state = g_brain[1].state = OFF;
    g_fetch = state;
    return 0;
}

// 0 idle, 1 running, 2 finished, 3 failed, 4 too little space.
int32_t vein_fetch_state(uint64_t *done, uint64_t *total) {
    init();
    char p[1300]; uint64_t d = 0, t = 0;
    for (int i = 0; i < PART_N; i++) {
        t += PARTS[i].size;
        if (part_here(i) || (i == PART_N - 1 && engine_path(p, sizeof p))) { d += PARTS[i].size; continue; }
        in_dir(p, sizeof p, PARTS[i].name); strcat(p, ".part"); d += size_of(p);
    }
    *done = d; *total = t;
    return g_fetch;
}

void vein_fetch(uint32_t go) {
    init();
    if (!go) { g_fetch_stop = 1; return; }
    if (g_fetch == 1) return;
    uint64_t d, t; vein_fetch_state(&d, &t);
    // Leaves Windows two gigabytes to breathe with.
    if (room() < t - d + 2147483648ull) { g_fetch = 4; return; }
    g_fetch_stop = 0; g_fetch = 1;
    if (!thread_go(fetch_work, NULL)) g_fetch = 3;
}

// ---- fetching what dictation needs: TinyASR's English pack and the voice detector (used by ear.c)

#define TINYASR HF "TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/"
static const Part EAR[] = {
    { "ear-en.tzf.gz", 33400935, "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53", TINYASR "en-ru-uk.tzf.gz" },
    { "ear-vad.onnx.gz", 1936861, "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13", TINYASR "silero_vad.onnx.gz" },
};
enum { EAR_N = 2 };
static volatile int g_ear, g_ear_stop;

// Where part `i` lies, and whether all of it is there. Part 2 is the folder's place for the library itself.
int vein_ear_file(int i, char *out, size_t cap) {
    init();
    in_dir(out, cap, EAR[i].name);
    return size_of(out) == EAR[i].size;
}
// Where a library that Vein carries is unpacked to.
void vein_library_file(const char *name, char *out, size_t cap) { init(); in_dir(out, cap, name); }

THREAD ear_fetch_work(void *arg) {
    (void)arg;
    char part[1300], whole[1200], curl[900];
    tool_path(curl, sizeof curl, "curl");
    int state = 2;
    for (int i = 0; i < EAR_N && state == 2; i++) {
        if (vein_ear_file(i, whole, sizeof whole)) continue;
        snprintf(part, sizeof part, "%s.part", whole);
        const char *argv[] = { curl, "-L", "--fail", "--retry", "5", "-C", "-", "-o", part, EAR[i].url, NULL };
        if (size_of(part) != EAR[i].size && !run_until(argv, &g_ear_stop)) state = g_ear_stop ? 0 : 3;
        else if (!file_is(part, EAR[i].sha)) { drop_file(part); state = 3; }
        else if (!move_file(part, whole)) state = 3;
    }
    g_ear = state;
    return 0;
}

// The same numbers as vein_fetch_state.
int32_t vein_ear_fetch_state(uint64_t *done, uint64_t *total) {
    char p[1300]; uint64_t d = 0, t = 0;
    for (int i = 0; i < EAR_N; i++) {
        t += EAR[i].size;
        if (vein_ear_file(i, p, 1200)) d += EAR[i].size; else { strcat(p, ".part"); d += size_of(p); }
    }
    *done = d; *total = t;
    return g_ear;
}

void vein_ear_fetch(uint32_t go) {
    init();
    if (!go) { g_ear_stop = 1; return; }
    if (g_ear == 1) return;
    if (room() < 268435456ull) { g_ear = 4; return; }
    g_ear_stop = 0; g_ear = 1;
    if (!thread_go(ear_fetch_work, NULL)) g_ear = 3;
}

// ---- fetching the browser engine
//
// Chromium comes from the Chromium Embedded Framework's own server, always the newest stable build for
// Windows, checked against the sum its index gives. Each version gets a folder; the last file written is "ready".

typedef struct { char name[200], sha1[41], version[40]; uint64_t size; } Build;
static volatile int g_web, g_web_stop, g_web_quiet;
static volatile uint64_t g_web_size;
static char g_web_part[1300];
#define WEB_HOST "https://cef-builds.spotifycdn.com/"

static uint32_t left(uint32_t x, int n) { return x << n | x >> (32 - n); }
static void sha1_block(uint32_t *h, const uint8_t *p) {
    uint32_t w[80], a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
    for (int i = 0; i < 16; i++) w[i] = (uint32_t)p[i * 4] << 24 | (uint32_t)p[i * 4 + 1] << 16 | (uint32_t)p[i * 4 + 2] << 8 | p[i * 4 + 3];
    for (int i = 16; i < 80; i++) w[i] = left(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    for (int i = 0; i < 80; i++) {
        uint32_t f = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
        uint32_t t = left(a, 5) + f + e + w[i]; e = d; d = c; c = left(b, 30); b = a; a = t;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
}
static int file_is1(const char *path, const char *want) {
    uint32_t h[5] = { 0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0 };
    FILE *f = OPEN_READ(path); uint8_t *b = calloc(1, 1048576 + 128);
    if (!f || !b) { if (f) fclose(f); free(b); return 0; }
    uint64_t all = 0;
    for (;;) {
        size_t n = fread(b, 1, 1048576, f); all += n;
        size_t i = 0; for (; i + 64 <= n; i += 64) sha1_block(h, b + i);
        if (n == 1048576) continue;
        size_t rest = n - i; memmove(b, b + i, rest); memset(b + rest, 0, 128); b[rest] = 0x80;
        size_t end = rest < 56 ? 64 : 128;
        for (int k = 0; k < 8; k++) b[end - 1 - (size_t)k] = (uint8_t)(all * 8 >> (k * 8));
        for (i = 0; i < end; i += 64) sha1_block(h, b + i);
        break;
    }
    fclose(f); free(b);
    char hex[41]; for (int i = 0; i < 5; i++) snprintf(hex + i * 8, 9, "%08x", h[i]);
    return strcmp(hex, want) == 0;
}

static int newer(const char *a, const char *b) {
    for (;;) {
        char *x, *y; unsigned long m = strtoul(a, &x, 10), n = strtoul(b, &y, 10);
        if (m != n) return m > n;
        if (*x != '.' || *y != '.') return 0;
        a = x + 1; b = y + 1;
    }
}
static int field(const char *from, const char *end, const char *key, char *out, size_t cap, const char *allowed) {
    const char *p = strstr(from, key); if (!p || p >= end) return 0;
    p += strlen(key); while (*p == ' ' || *p == ':' || *p == '"') p++;
    size_t n = strspn(p, allowed); if (!n || n >= cap) return 0;
    memcpy(out, p, n); out[n] = 0; return 1;
}
#define DIGITS "0123456789"
#define NAMES DIGITS "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ._+-"
// The newest stable build in the index, which lists every build ever made.
static int newest(char *json, Build *best) {
    char *p = strstr(json, "\"windows64\""), *stop = p ? strstr(p + 11, "\": {\"versions\"") : NULL;
    if (!p) return 0;
    if (!stop) stop = p + strlen(p);
    best->version[0] = 0;
    for (p = strstr(p, "\"cef_version\""); p && p < stop;) {
        char *next = strstr(p + 12, "\"cef_version\""), *end = next && next < stop ? next : stop;
        char channel[20], version[40], size[24], name[200], sum[60];
        if (field(p, end, "\"channel\"", channel, sizeof channel, NAMES) && !strcmp(channel, "stable") && field(p, end, "\"cef_version\"", version, sizeof version, DIGITS ".")
            && (!best->version[0] || newer(version, best->version))) {
            for (char *f = strstr(p, "\"name\""); f && f < end; f = strstr(f + 6, "\"name\"")) {
                if (!field(f, end, "\"name\"", name, sizeof name, NAMES) || !strstr(name, "_windows64_minimal.tar.")) continue;
                if (field(f, end, "\"sha1\"", sum, sizeof sum, DIGITS "abcdef") && strlen(sum) == 40 && field(f, end, "\"size\"", size, sizeof size, DIGITS)) {
                    strcpy(best->name, name); strcpy(best->sha1, sum); strcpy(best->version, version); best->size = strtoull(size, NULL, 10);
                }
                break;
            }
        }
        p = next;
    }
    return best->version[0] != 0;
}

static void web_dir(char *out, size_t n, const char *leaf) {
    char own[1100]; snprintf(own, sizeof own, "%s", g_dir);
    char *cut = strrchr(own, SEP[0]); if (cut) *cut = 0;
    snprintf(out, n, "%s" SEP "web", own); make_dir(out);
    if (leaf) snprintf(out, n, "%s" SEP "web" SEP "%s", own, leaf);
}

// The folder of the newest finished version, or 0.
int vein_web_folder(char *out, size_t cap, char *version, size_t vcap) {
    init();
    char root[1200], p[1500], best[40] = "";
    web_dir(root, sizeof root, NULL);
#ifdef _WIN32
    snprintf(p, sizeof p, "%s\\*", root);
    WIN32_FIND_DATAW d; wchar_t *w = to_wide(p); HANDLE h = w ? FindFirstFileW(w, &d) : INVALID_HANDLE_VALUE; free(w);
    if (h == INVALID_HANDLE_VALUE) return 0;
    do { char leaf[300]; WideCharToMultiByte(CP_UTF8, 0, d.cFileName, -1, leaf, sizeof leaf, NULL, NULL);
#else
    DIR *h = opendir(root); struct dirent *d;
    if (!h) return 0;
    while ((d = readdir(h))) { const char *leaf = d->d_name;
#endif
        if (strlen(leaf) >= sizeof best || strspn(leaf, DIGITS ".") != strlen(leaf) || leaf[0] == '.') continue;
        snprintf(p, sizeof p, "%s" SEP "%s" SEP "ready", root, leaf);
        if (size_of(p) && (!best[0] || newer(leaf, best))) strcpy(best, leaf);
#ifdef _WIN32
    } while (FindNextFileW(h, &d));
    FindClose(h);
#else
    }
    closedir(h);
#endif
    if (!best[0]) return 0;
    if (out) snprintf(out, cap, "%s" SEP "%s", root, best);
    if (version) snprintf(version, vcap, "%s", best);
    return 1;
}

// Deletes finished versions older than the one in use. A folder still in use cannot be renamed, so it stays.
static void drop_tree(const char *dir) {
#ifdef _WIN32
    wchar_t *w = to_wide(dir); if (!w) return;
    wchar_t from[1400] = L""; wcsncpy(from, w, 1390); free(w);
    SHFILEOPSTRUCTW op = { .wFunc = FO_DELETE, .pFrom = from, .fFlags = FOF_NO_UI };
    SHFileOperationW(&op);
#else
    const char *argv[] = { "/bin/rm", "-rf", "--", dir, NULL }; int never = 0;
    run_until(argv, &never);
#endif
}

THREAD web_work(void *arg) {
    (void)arg;
    char list[1300], curl[900], tar[900], url[600], dir[1300], want[1300], p[1500], q[1500], have[40] = "";
    tool_path(curl, sizeof curl, "curl"); tool_path(tar, sizeof tar, "tar");
    web_dir(list, sizeof list, "index.json");
    Build b = { 0 };
    int state = 3;
    const char *ask[] = { curl, "-L", "--fail", "--retry", "3", "-o", list, WEB_HOST "index.json", NULL };
    if (run_until(ask, &g_web_stop)) {
        FILE *f = OPEN_READ(list); uint64_t n = size_of(list); char *json = n && n < 200000000 ? malloc((size_t)n + 1) : NULL;
        if (f && json) { json[fread(json, 1, (size_t)n, f)] = 0; if (!newest(json, &b)) b.version[0] = 0; }
        if (f) fclose(f);
        free(json);
    }
    drop_file(list);
    if (b.version[0] && vein_web_folder(NULL, 0, have, sizeof have) && !newer(b.version, have)) state = 2;
    else if (b.version[0]) {
        g_web_size = b.size;
        web_dir(p, sizeof p, b.name); snprintf(g_web_part, sizeof g_web_part, "%s", p);
        snprintf(dir, sizeof dir, "%s.new", p); web_dir(want, sizeof want, b.version);
        strcpy(url, WEB_HOST); char *u = url + strlen(url);
        for (const char *c = b.name; *c && u < url + 590; c++) if (*c == '+') { memcpy(u, "%2B", 3); u += 3; } else *u++ = *c;
        *u = 0;
        const char *get[] = { curl, "-L", "--fail", "--retry", "5", "-C", "-", "-o", p, url, NULL };
        if (room() < b.size + 420000000ull + 2147483648ull) state = 4;
        else if ((size_of(p) == b.size || run_until(get, &g_web_stop)) && size_of(p) == b.size) {
            if (!file_is1(p, b.sha1)) drop_file(p);
            else {
                drop_tree(dir); make_dir(dir);
                const char *open[] = { tar, "-xf", p, "-C", dir, "--strip-components=2",
#ifndef _WIN32
                    "--wildcards",
#endif
                    "--exclude=*.lib", "--exclude=*bootstrapc.exe", "*/Release/*", "*/Resources/*", NULL };
                if (run_until(open, &g_web_stop)) {
                    snprintf(p, sizeof p, "%s" SEP "bootstrap.exe", dir); snprintf(q, sizeof q, "%s" SEP "VeinWeb.exe", dir);
                    int ok = move_file(p, q);
                    snprintf(p, sizeof p, "%s" SEP "libcef.dll", dir); snprintf(q, sizeof q, "%s" SEP "ready", dir);
                    if (ok && size_of(p)) {
#ifdef _WIN32
                        FILE *f = open_file(q, L"wb");
#else
                        FILE *f = fopen(q, "wb");
#endif
                        if (f) { fputs(b.version, f); fclose(f); }
                        drop_tree(want);
                        if (f && move_file(dir, want)) { state = 2; drop_file(g_web_part); }
                    }
                }
                if (state != 2) drop_tree(dir);
            }
        }
    }
    if (g_web_stop) state = 0;
    g_web = g_web_quiet && state != 2 ? 0 : state;
    g_web_quiet = 0;
    return 0;
}

// 0 idle, 1 running, 2 finished, 3 failed, 4 too little space. An update in the background says 0.
int32_t vein_web_fetch_state(uint64_t *done, uint64_t *total) {
    *total = g_web_size ? g_web_size : 181219954;
    *done = g_web == 1 && g_web_part[0] ? size_of(g_web_part) : 0;
    return g_web_quiet ? 0 : g_web;
}
void vein_web_fetch(uint32_t go) {
#ifdef __APPLE__
    (void)go; // pages come from WebKit there, so there is nothing to fetch
    return;
#endif
    init();
    if (!go) { if (!g_web_quiet) g_web_stop = 1; return; }
    if (g_web == 1) { if (go == 1) g_web_quiet = 0; return; }
    g_web_stop = 0; g_web = 1; g_web_quiet = go == 2;
    if (!thread_go(web_work, NULL)) { g_web = 3; g_web_quiet = 0; }
}
int32_t vein_web_here(void) { return vein_web_folder(NULL, 0, NULL, 0); }

// ---- one small download, for updates. 0 idle, 1 running, 2 arrived, 3 did not.
static volatile int g_one, g_one_stop;
static char g_one_url[700], g_one_path[1500], g_one_most[24];
#ifndef VEIN_ONE_PROTO
#define VEIN_ONE_PROTO "=https"
#endif
THREAD one_work(void *arg) {
    (void)arg;
    char curl[900]; tool_path(curl, sizeof curl, "curl");
    drop_file(g_one_path);
    const char *argv[] = { curl, "--fail", "--silent", "--proto", VEIN_ONE_PROTO, "--connect-timeout", "20", "--speed-limit", "200", "--speed-time", "60", "--max-filesize", g_one_most, "-o", g_one_path, g_one_url, NULL };
    g_one = run_until(argv, &g_one_stop) ? 2 : 3;
    return 0;
}
int32_t vein_one_state(void) { return g_one; }
void vein_one_end(void) { if (g_one == 1) g_one_stop = 1; }
int32_t vein_one(const uint8_t *url, size_t n, const uint8_t *path, size_t m, uint64_t most) {
    init();
    if (g_one == 1 || n >= sizeof g_one_url || m >= sizeof g_one_path) return 0;
    memcpy(g_one_url, url, n); g_one_url[n] = 0; memcpy(g_one_path, path, m); g_one_path[m] = 0;
    snprintf(g_one_most, sizeof g_one_most, "%llu", (unsigned long long)most);
    g_one_stop = 0; g_one = 1;
    if (!thread_go(one_work, NULL)) g_one = 3;
    return 1;
}

// ---- looking inside archives
//
// The system's own `tar` reads them (libarchive: zip, 7z, rar, tar, iso, cab and more), in a cage: it may
// write only to the folder made for it, and on a Mac it has no network either. A thread watches how much
// comes out and ends it when an archive turns out to be a bomb or the disk runs low.

enum { P_NONE = 0, P_BUSY = 1, P_DONE = 2, P_FAILED = 3, P_BOMB = 4, P_FULL = 5, P_STOPPED = 6 };
enum { PACKS = 16, MANY_FILES = 300000 };
typedef struct { volatile int state, stop; volatile uint64_t bytes, files; char from[4096], dir[4096]; } Pack;
static Pack g_pack[PACKS];
static char g_den[3000];

#ifdef _WIN32
static HANDLE g_den_lock = INVALID_HANDLE_VALUE;
static HANDLE lock_file(const char *p) { wchar_t *w = to_wide(p); HANDLE h = w ? CreateFileW(w, GENERIC_WRITE, 0, NULL, OPEN_ALWAYS, 0, NULL) : INVALID_HANDLE_VALUE; free(w); return h; }
#define LOCKED(h) ((h) != INVALID_HANDLE_VALUE)
#define UNLOCK(h) CloseHandle(h)
#else
static int g_den_lock = -1;
static int lock_file(const char *p) {
    int f = open(p, O_RDWR | O_CREAT | O_CLOEXEC, 0600);
    if (f >= 0 && flock(f, LOCK_EX | LOCK_NB) != 0) { close(f); f = -1; }
    return f;
}
#define LOCKED(h) ((h) >= 0)
#define UNLOCK(h) close(h)
#endif

// Adds up a folder. With `tidy` it also takes out links that point outside it.
static void measure(const char *dir, int deep, int tidy, uint64_t *bytes, uint64_t *files) {
    if (deep > 60) return;
    char *p = malloc(8192); if (!p) return;
#ifdef _WIN32
    snprintf(p, 8192, "%s\\*", dir);
    WIN32_FIND_DATAW d; wchar_t *w = to_wide(p); HANDLE h = w ? FindFirstFileW(w, &d) : INVALID_HANDLE_VALUE; free(w);
    if (h != INVALID_HANDLE_VALUE) {
        do {
            if (!wcscmp(d.cFileName, L".") || !wcscmp(d.cFileName, L"..")) continue;
            char n[800]; WideCharToMultiByte(CP_UTF8, 0, d.cFileName, -1, n, sizeof n, NULL, NULL);
            snprintf(p, 8192, "%s\\%s", dir, n); ++*files;
            if (d.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) {
                if (tidy) { wchar_t *x = to_wide(p); if (x) { if (d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) RemoveDirectoryW(x); else DeleteFileW(x); } free(x); }
            } else if (d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                // Disc images hold read-only folders, which could not be taken away again.
                if (tidy && d.dwFileAttributes & FILE_ATTRIBUTE_READONLY) { wchar_t *x = to_wide(p); if (x) SetFileAttributesW(x, d.dwFileAttributes & ~(DWORD)FILE_ATTRIBUTE_READONLY); free(x); }
                measure(p, deep + 1, tidy, bytes, files);
            } else *bytes += ((uint64_t)d.nFileSizeHigh << 32) | d.nFileSizeLow;
        } while (FindNextFileW(h, &d));
        FindClose(h);
    }
#else
    DIR *h = opendir(dir);
    for (struct dirent *e; h && (e = readdir(h));) {
        if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
        struct stat s; snprintf(p, 8192, "%s/%s", dir, e->d_name);
        if (lstat(p, &s) != 0) continue;
        ++*files;
        if (S_ISLNK(s.st_mode)) {
            char to[2048]; ssize_t n = tidy ? readlink(p, to, sizeof to - 1) : 0;
            if (n > 0) { to[n] = 0; if (to[0] == '/' || strstr(to, "..")) unlink(p); }
        } else if (S_ISDIR(s.st_mode)) {
            if (tidy && (s.st_mode & 0700) != 0700) chmod(p, 0700); // an archive may ask for a folder nobody can open
            measure(p, deep + 1, tidy, bytes, files);
        } else *bytes += (uint64_t)s.st_blocks * 512; // what it takes up, so a file full of holes counts as small
    }
    if (h) closedir(h);
#endif
    free(p);
}

#ifdef _WIN32
// A folder that programs of low integrity may write in, and what they put there.
static int make_low_dir(const char *dir) {
    PSECURITY_DESCRIPTOR sd = NULL; wchar_t *w = to_wide(dir);
    int ok = w && ConvertStringSecurityDescriptorToSecurityDescriptorW(L"S:(ML;OICI;NW;;;LW)", SDDL_REVISION_1, &sd, NULL);
    SECURITY_ATTRIBUTES a = { sizeof a, sd, FALSE };
    ok = ok && CreateDirectoryW(w, &a);
    LocalFree(sd); free(w);
    return ok;
}
#else
static int make_low_dir(const char *dir) { return mkdir(dir, 0700) == 0; }
#endif

static uint64_t room_at(const char *dir) {
#ifdef _WIN32
    ULARGE_INTEGER f = { 0 }; wchar_t *w = to_wide(dir); if (w) GetDiskFreeSpaceExW(w, &f, NULL, NULL); free(w); return f.QuadPart;
#else
    struct statvfs s; return statvfs(dir, &s) == 0 ? (uint64_t)s.f_bavail * s.f_frsize : 0;
#endif
}

static const char IN_DIR[] = "DIR";
// The system's `tar` with `words`, where DIR stands for the one folder it may write in.
#ifdef _WIN32
// This program's settings, with `dir` as the place for passing files. 7z and iso are put together in one of those
// first, and the low integrity below lets it be nowhere else.
static wchar_t *env_with_tmp(const char *dir) {
    wchar_t *all = GetEnvironmentStringsW(), *d = to_wide(dir), *out = NULL;
    if (all && d) {
        size_t n = 0; while (all[n]) n += wcslen(all + n) + 1;
        size_t k = 0, room = n + 2 * (wcslen(d) + 8) + 2;
        out = malloc(room * sizeof *out);
        if (out) {
            for (const wchar_t *e = all; *e; e += wcslen(e) + 1) {
                if (!_wcsnicmp(e, L"TMP=", 4) || !_wcsnicmp(e, L"TEMP=", 5)) continue;
                size_t l = wcslen(e) + 1; memcpy(out + k, e, l * sizeof *out); k += l;
            }
            k += (size_t)_snwprintf(out + k, room - k, L"TEMP=%ls", d) + 1;
            k += (size_t)_snwprintf(out + k, room - k, L"TMP=%ls", d) + 1;
            out[k] = 0;
        }
    }
    if (all) FreeEnvironmentStringsW(all);
    free(d);
    return out;
}
#endif
static Proc run_caged(const char *const *words, const char *dir) {
    char tar[900]; const char *argv[40]; int n = 0;
#ifdef _WIN32
    tool_path(tar, sizeof tar, "tar");
    wchar_t cmd[8192] = L"";
    argv[n++] = tar; for (; *words; words++) argv[n++] = *words == IN_DIR ? dir : *words;
    argv[n] = NULL;
    for (int i = 0; argv[i]; i++) add_arg(cmd, 8192, argv[i]);
    // Low integrity: Windows itself then refuses writes anywhere but the folder marked for it.
    HANDLE mine = NULL, low = NULL; PSID sid = NULL; PROCESS_INFORMATION pi = { 0 };
    wchar_t *env = env_with_tmp(dir);
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_ADJUST_DEFAULT | TOKEN_QUERY | TOKEN_ASSIGN_PRIMARY, &mine)
        && DuplicateTokenEx(mine, 0, NULL, SecurityImpersonation, TokenPrimary, &low) && ConvertStringSidToSidW(L"S-1-16-4096", &sid)) {
        TOKEN_MANDATORY_LABEL l = { .Label = { .Sid = sid, .Attributes = SE_GROUP_INTEGRITY } };
        STARTUPINFOW si = { .cb = sizeof si };
        if (SetTokenInformation(low, TokenIntegrityLevel, &l, (DWORD)(sizeof l + GetLengthSid(sid)))
            && CreateProcessAsUserW(low, NULL, cmd, NULL, NULL, FALSE, CREATE_NO_WINDOW | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | BELOW_NORMAL_PRIORITY_CLASS, env, NULL, &si, &pi)) {
            HANDLE j = CreateJobObjectW(NULL, NULL); // kept open for as long as Vein runs, and ends with it
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION li = { 0 };
            li.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
            li.BasicLimitInformation.ActiveProcessLimit = 1; li.ProcessMemoryLimit = (SIZE_T)3 << 30;
            SetInformationJobObject(j, JobObjectExtendedLimitInformation, &li, sizeof li);
            AssignProcessToJobObject(j, pi.hProcess);
            ResumeThread(pi.hThread); CloseHandle(pi.hThread);
        }
    }
    LocalFree(sid); free(env); if (low) CloseHandle(low); if (mine) CloseHandle(mine);
    return pi.hProcess;
#else
    tool_path(tar, sizeof tar, "bsdtar");
#ifdef __APPLE__
    char real[4096], key[4200];
    if (!realpath(dir, real)) return 0;
    snprintf(key, sizeof key, "DIR=%s", real);
    const char *cage = "(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath (param \"DIR\")) (literal \"/dev/null\"))"
        "(deny process-exec*)(allow process-exec* (literal \"/usr/bin/bsdtar\"))";
    // 7z and iso are put together in a file of their own first, and the cage lets that be nowhere but here.
    char tmp[4200]; snprintf(tmp, sizeof tmp, "TMPDIR=%s", real);
    const char *first[] = { "/usr/bin/env", "LC_ALL=en_US.UTF-8", tmp, "/usr/bin/sandbox-exec", "-D", key, "-p", cage, tar, NULL };
    dir = real;
#else
    const char *first[] = { "/usr/bin/env", "LC_ALL=C.UTF-8", tar, NULL };
#endif
    for (int i = 0; first[i]; i++) argv[n++] = first[i];
    for (; *words; words++) argv[n++] = *words == IN_DIR ? dir : *words;
    argv[n] = NULL;
    // The language setting is for names: without it the unpacker drops every file with an accent in its name.
    lock_on(&g_lock); Proc p = run(argv); lock_off(&g_lock);
    return p;
#endif
}

#ifdef _WIN32
static int is_there(const char *p) { wchar_t *w = to_wide(p); int y = w && GetFileAttributesW(w) != INVALID_FILE_ATTRIBUTES; free(w); return y; }
static int move_dir(const char *a, const char *b) { wchar_t *f = to_wide(a), *t = to_wide(b); int y = f && t && MoveFileW(f, t); free(f); free(t); return y; }
#else
static int is_there(const char *p) { struct stat s; return !lstat(p, &s); }
static int move_dir(const char *a, const char *b) { return !rename(a, b); }
#endif

#include "repack.h"
#include "keeper.h"
#ifdef __APPLE__
#include "photos.h"
#endif

THREAD pack_work(void *arg) {
    Pack *k = arg;
#ifdef __APPLE__
    if (is_photos(k->from)) {
        int how = photos_open(k);
        if (k->stop || (how != P_DONE && how != PH_SOME_AWAY)) drop_tree(k->dir);
        k->state = k->stop ? P_NONE : how;
        return 0;
    }
#endif
    uint64_t whole = size_of(k->from), most = whole * 200 > 4294967296ull ? whole * 200 : 4294967296ull;
    int state = P_FAILED, code = 1;
    // A password nobody uses: without one, a locked archive would wait for typing that cannot come.
#ifdef _WIN32
    const char *words[] = { "-x", "--passphrase", "-", "-f", k->from, "-C", IN_DIR, NULL };
#else
    const char *words[] = { "-x", "--no-same-owner", "--no-same-permissions", "--no-xattrs", "--no-acls", "--no-fflags", "--passphrase", "-", "-f", k->from, "-C", IN_DIR, NULL };
#endif
    Proc p = run_caged(words, k->dir);
    for (int turn = 0; p; turn++) {
        if (over(p, &code)) { state = code == 0 ? P_DONE : P_FAILED; break; }
        if (k->stop) { state = P_STOPPED; break; }
        if (turn % 8 == 7) {
            uint64_t b = 0, n = 0; measure(k->dir, 0, 0, &b, &n); k->bytes = b; k->files = n;
            if (b > most || n > MANY_FILES) { state = P_BOMB; break; }
            if (room_at(k->dir) < 2147483648ull) { state = P_FULL; break; }
        }
        nap(turn < 40 ? 15 : 60);
    }
    if (p && state != P_DONE && !(state == P_FAILED)) end_run(p);
#ifdef _WIN32
    else if (p) CloseHandle(p);
#endif
    uint64_t b = 0, n = 0; measure(k->dir, 0, 1, &b, &n); k->bytes = b; k->files = n;
    // A damaged archive often still gives up most of what it holds. That is worth showing.
    if (state == P_FAILED && b > 0) state = P_DONE + 8;
    if (state >= P_FAILED && state != P_DONE + 8) drop_tree(k->dir);
    if (!k->stop && (state == P_DONE || state == P_DONE + 8)) keep_start(k->from, k->dir, state != P_DONE);
    k->state = state;
    if (k->stop) k->state = P_NONE;
    return 0;
}

// Makes this run's folder below `base`, and clears those left by runs that did not end well.
uint64_t vein_den(const uint8_t *base, size_t n, uint8_t *out, size_t cap) {
    init();
    char top[2000], p[2600], *b = copy_n(base, n);
    if (!b || n > 1500) { free(b); return 0; }
    make_dir(b);
    char lost[2000], from[2700], to[2700]; snprintf(lost, sizeof lost, "%s" SEP "unsaved", b);
    snprintf(top, sizeof top, "%s" SEP "unpacked", b); free(b); make_dir(top);
#ifdef _WIN32
    snprintf(p, sizeof p, "%s\\*", top);
    WIN32_FIND_DATAW d; wchar_t *w = to_wide(p); HANDLE h = w ? FindFirstFileW(w, &d) : INVALID_HANDLE_VALUE; free(w);
    if (h != INVALID_HANDLE_VALUE) {
        do {
            if (d.cFileName[0] == L'.') continue;
            char leaf[500]; WideCharToMultiByte(CP_UTF8, 0, d.cFileName, -1, leaf, sizeof leaf, NULL, NULL);
#else
    DIR *h = opendir(top);
    if (h) {
        for (struct dirent *e; (e = readdir(h));) {
            if (e->d_name[0] == '.') continue;
            const char *leaf = e->d_name;
#endif
            snprintf(p, sizeof p, "%s" SEP "%.250s" SEP "lock", top, leaf);
            __auto_type l = lock_file(p);
            if (LOCKED(l)) {
                UNLOCK(l); snprintf(p, sizeof p, "%s" SEP "%.250s", top, leaf);
                // Work nobody saved is kept. Should it not move, the whole folder stays for another try.
                snprintf(from, sizeof from, "%s" SEP "unsaved", p); snprintf(to, sizeof to, "%s" SEP "%.250s", lost, leaf);
                if (is_there(from)) { make_dir(lost); if (!move_dir(from, to)) continue; }
                drop_tree(p);
            }
#ifdef _WIN32
        } while (FindNextFileW(h, &d));
        FindClose(h);
#else
        }
        closedir(h);
#endif
    }
    uint8_t r[6]; random_bytes(r, 6);
    snprintf(g_den, sizeof g_den, "%s" SEP "%02x%02x%02x%02x%02x%02x", top, r[0], r[1], r[2], r[3], r[4], r[5]); make_dir(g_den);
    snprintf(p, sizeof p, "%s" SEP "lock", g_den); g_den_lock = lock_file(p);
    size_t len = strlen(g_den);
    if (!LOCKED(g_den_lock) || len > cap) return 0;
    memcpy(out, g_den, len);
    return len;
}

// The full name of the person at this machine, or the short one when there is no full one.
uint64_t vein_who(uint8_t *out, size_t cap) {
    char name[400] = "";
#ifdef _WIN32
    typedef BOOLEAN(WINAPI * Full)(int, LPWSTR, PULONG);
    wchar_t w[200]; ULONG n = 200; HMODULE m = LoadLibraryExW(L"secur32.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    Full full = m ? (Full)(void *)GetProcAddress(m, "GetUserNameExW") : NULL;
    if (!full || !full(3 /* NameDisplay */, w, &n) || !w[0]) { if (!GetEnvironmentVariableW(L"USERNAME", w, 200)) w[0] = 0; }
    if (m) FreeLibrary(m);
    WideCharToMultiByte(CP_UTF8, 0, w, -1, name, sizeof name, NULL, NULL);
#else
    struct passwd *p = getpwuid(getuid());
    if (p) { snprintf(name, sizeof name, "%s", p->pw_gecos ? p->pw_gecos : ""); name[strcspn(name, ",")] = 0; if (!name[0]) snprintf(name, sizeof name, "%s", p->pw_name); }
#endif
    size_t len = strlen(name);
    if (len > cap) return 0;
    memcpy(out, name, len);
    return len;
}

// Starts taking `from` apart into `dir`. A number to ask about it with, or 0.
uint32_t vein_unpack(const uint8_t *from, size_t fn, const uint8_t *dir, size_t dn) {
    init();
    if (!g_den[0] || fn > 4000 || dn > 4000) return 0;
    for (int i = 0; i < PACKS; i++) {
        Pack *k = &g_pack[i];
        if (k->state != P_NONE) continue;
        memset(k, 0, sizeof *k); memcpy(k->from, from, fn); memcpy(k->dir, dir, dn);
        if (!make_low_dir(k->dir)) return 0;
        k->state = P_BUSY;
        if (!thread_go(pack_work, k)) { k->state = P_NONE; return 0; }
        return (uint32_t)i + 1;
    }
    return 0;
}

// 1 working, 2 done, 3 cannot be read, 4 far too much inside, 5 disk nearly full, 10 damaged but partly read,
// and for the library of Photos: 11 macOS said no, 12 on another disk, 13 not understood, 14 done but some are only in iCloud. An end is told once.
int32_t vein_unpacked(uint32_t which, uint64_t *bytes, uint64_t *files) {
    if (which < 1 || which > PACKS) return P_FAILED;
    Pack *k = &g_pack[which - 1]; int s = k->state;
    *bytes = k->bytes; *files = k->files;
    if (s != P_BUSY) k->state = P_NONE;
    return s;
}
void vein_unpack_stop(uint32_t which) { if (which >= 1 && which <= PACKS) { Pack *k = &g_pack[which - 1]; k->stop = 1; if (k->state != P_BUSY) k->state = P_NONE; } }

void vein_den_end(void) {
    if (!g_den[0]) return;
    for (int i = 0; i < PACKS; i++) g_pack[i].stop = 1;
    keep_end();
    for (int t = 0; t < 60; t++) { int busy = 0; for (int i = 0; i < PACKS; i++) busy |= g_pack[i].state == P_BUSY; if (!busy) break; nap(50); }
    if (LOCKED(g_den_lock)) UNLOCK(g_den_lock);
    drop_tree(g_den); g_den[0] = 0;
}
