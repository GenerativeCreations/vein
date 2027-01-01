// How programs on this PC talk to a running Vein: one line in, one line out.
//
// Windows: a named pipe only this user may open, and only from this computer. Elsewhere: a socket
// file only this user may open. The lines are JSON-RPC (MCP); `agent.blood` reads and answers them.
// `vein --mcp` is a small go-between that joins its own input and output to that pipe, because that
// is how agents start tools.
#ifndef _WIN32
#define _GNU_SOURCE
#endif
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { MOST_CLIENTS = 8, MOST_LINE = 1048576 };

#ifdef _WIN32
#include <windows.h>
#include <sddl.h>
#include <process.h>
typedef HANDLE End;
#define NO_END INVALID_HANDLE_VALUE
typedef CRITICAL_SECTION Lock;
#define lock_init InitializeCriticalSection
#define lock_on EnterCriticalSection
#define lock_off LeaveCriticalSection
#define THREAD static unsigned __stdcall
typedef unsigned (__stdcall *Work)(void *);
static int thread_go(Work f, void *p) { uintptr_t t = _beginthreadex(NULL, 0, f, p, 0, NULL); if (t) CloseHandle((HANDLE)t); return t != 0; }

// Each user has their own pipe name; the access list lets in that user only.
static int who(wchar_t *sid, size_t n) {
    HANDLE t; BYTE b[256]; DWORD len; LPWSTR s = NULL; int ok = 0;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &t)) return 0;
    if (GetTokenInformation(t, TokenUser, b, sizeof b, &len) && ConvertSidToStringSidW(((TOKEN_USER *)b)->User.Sid, &s)) { ok = wcslen(s) < n; if (ok) wcscpy(sid, s); LocalFree(s); }
    CloseHandle(t);
    return ok;
}
static void pipe_name(wchar_t *out, size_t n) { wchar_t sid[200] = L""; who(sid, 200); swprintf(out, n, L"\\\\.\\pipe\\vein-%ls", sid); }

// Reads and writes wait on their own events, so one end can do both at once.
static long io(End e, void *buf, size_t n, int writing) {
    OVERLAPPED o = { .hEvent = CreateEventW(NULL, TRUE, FALSE, NULL) };
    DWORD got = 0;
    BOOL ok = writing ? WriteFile(e, buf, (DWORD)n, NULL, &o) : ReadFile(e, buf, (DWORD)n, NULL, &o);
    if (ok || GetLastError() == ERROR_IO_PENDING) ok = GetOverlappedResult(e, &o, &got, TRUE);
    CloseHandle(o.hEvent);
    return ok ? (long)got : -1;
}
static long end_read(End e, void *b, size_t n) { return io(e, b, n, 0); }
static long end_write(End e, const void *b, size_t n) { return io(e, (void *)b, n, 1); }
static void end_close(End e) { CancelIoEx(e, NULL); DisconnectNamedPipe(e); CloseHandle(e); }
#else
#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>
typedef int End;
#define NO_END (-1)
typedef pthread_mutex_t Lock;
#define lock_init(l) pthread_mutex_init(l, NULL)
#define lock_on pthread_mutex_lock
#define lock_off pthread_mutex_unlock
#define THREAD static void *
typedef void *(*Work)(void *);
static int thread_go(Work f, void *p) { pthread_t t; int ok = pthread_create(&t, NULL, f, p) == 0; if (ok) pthread_detach(t); return ok; }
#ifdef __APPLE__
#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0x80000   // older SDKs lack the name
#endif
int vein_mac_self(char *out, uint32_t cap);
#endif
static void socket_name(struct sockaddr_un *a) {
    const char *h = getenv("HOME");
    *a = (struct sockaddr_un){ .sun_family = AF_UNIX };
    snprintf(a->sun_path, sizeof a->sun_path, "%s/.vein-agent", h ? h : "/tmp");
}
static long end_read(End e, void *b, size_t n) { return read(e, b, n); }
static long end_write(End e, const void *b, size_t n) { return send(e, b, n, MSG_NOSIGNAL); }
static void end_close(End e) { shutdown(e, SHUT_RDWR); close(e); }
#endif

typedef struct Line { struct Line *next; uint64_t client; size_t n; char *text; } Line;
typedef struct { End end; uint64_t id; } Client;

static Lock g_lock;
static int g_on;
static Client g_all[MOST_CLIENTS];
static uint64_t g_next = 1;
static Line *g_first, *g_last;

static void say(uint64_t client, char *text, size_t n) {
    Line *l = calloc(1, sizeof *l);
    if (!l) { free(text); return; }
    l->client = client; l->text = text; l->n = n;
    if (g_last) g_last->next = l; else g_first = l;
    g_last = l;
}

THREAD client_work(void *arg) {
    Client c = *(Client *)arg;
    free(arg);
    char *line = malloc(MOST_LINE), part[65536];
    size_t n = 0; int skip = 0;
    for (long r; line && (r = end_read(c.end, part, sizeof part)) > 0;) {
        for (long i = 0; i < r; i++) {
            if (part[i] != '\n') { if (n < MOST_LINE) line[n++] = part[i]; else skip = 1; continue; }
            if (n && !skip) {
                char *t = malloc(n);
                if (t) { memcpy(t, line, n); lock_on(&g_lock); say(c.id, t, n); lock_off(&g_lock); }
            }
            n = 0; skip = 0;
        }
    }
    free(line);
    lock_on(&g_lock);
    for (int i = 0; i < MOST_CLIENTS; i++) if (g_all[i].id == c.id) { g_all[i].id = 0; end_close(c.end); }
    say(c.id, NULL, 0);   // an empty line says this client is gone
    lock_off(&g_lock);
    return 0;
}

static void welcome(End e) {
    Client *c = malloc(sizeof *c);
    int slot = -1;
    lock_on(&g_lock);
    for (int i = 0; i < MOST_CLIENTS && slot < 0; i++) if (!g_all[i].id) slot = i;
    if (c && slot >= 0) { *c = (Client){ e, g_next++ }; g_all[slot] = *c; }
    lock_off(&g_lock);
    if (!c || slot < 0) { free(c); end_close(e); return; }
    if (!thread_go(client_work, c)) { lock_on(&g_lock); g_all[slot].id = 0; lock_off(&g_lock); free(c); end_close(e); }
}

THREAD door_work(void *arg) {
#ifdef _WIN32
    (void)arg;
    wchar_t name[300], sid[200] = L"", rule[300];
    pipe_name(name, 300); who(sid, 200);
    swprintf(rule, 300, L"D:P(A;;GA;;;%ls)", sid);
    SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, FALSE };
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(rule, SDDL_REVISION_1, &sa.lpSecurityDescriptor, NULL)) return 0;
    for (int first = 1;; first = 0) {
        HANDLE p = CreateNamedPipeW(name, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | (first ? FILE_FLAG_FIRST_PIPE_INSTANCE : 0),
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, 65536, 65536, 0, &sa);
        if (p == INVALID_HANDLE_VALUE) break;   // another Vein window already listens
        OVERLAPPED o = { .hEvent = CreateEventW(NULL, TRUE, FALSE, NULL) };
        DWORD got = 0;
        BOOL ok = ConnectNamedPipe(p, &o);
        if (!ok) { DWORD e = GetLastError(); ok = e == ERROR_PIPE_CONNECTED || (e == ERROR_IO_PENDING && GetOverlappedResult(p, &o, &got, TRUE)); }
        CloseHandle(o.hEvent);
        if (ok) welcome(p); else { CloseHandle(p); Sleep(50); }
    }
#else
    int s = (int)(intptr_t)arg;
    for (int c; (c = accept(s, NULL, NULL)) >= 0;) welcome(c);
#endif
    return 0;
}

// Starts listening. 0 when another Vein already does.
int32_t vein_agent_open(void) {
    if (g_on) return 1;
    lock_init(&g_lock);
#ifdef _WIN32
    wchar_t name[300]; pipe_name(name, 300);
    if (WaitNamedPipeW(name, 1) || GetLastError() != ERROR_FILE_NOT_FOUND) return 0;
    g_on = thread_go(door_work, NULL);
#else
    struct sockaddr_un a; socket_name(&a);
    int t = socket(AF_UNIX, SOCK_STREAM, 0);
    if (connect(t, (struct sockaddr *)&a, sizeof a) == 0) { close(t); return 0; }
    close(t); unlink(a.sun_path);
    int s = socket(AF_UNIX, SOCK_STREAM, 0);
    mode_t old = umask(0177);
    int ok = s >= 0 && bind(s, (struct sockaddr *)&a, sizeof a) == 0 && listen(s, 4) == 0;
    umask(old);
    g_on = ok && thread_go(door_work, (void *)(intptr_t)s);
#endif
    return g_on;
}

// The next line: 1 with text, 2 when a client left, 0 for none.
int32_t vein_agent_next(uint64_t *client, uint64_t *len, uint8_t *out, size_t cap) {
    if (!g_on) return 0;
    lock_on(&g_lock);
    Line *l = g_first;
    if (l) { g_first = l->next; if (!g_first) g_last = NULL; }
    lock_off(&g_lock);
    if (!l) return 0;
    int32_t kind = l->text ? 1 : 2;
    *client = l->client; *len = 0;
    if (l->text && l->n <= cap) { memcpy(out, l->text, l->n); *len = l->n; }
    free(l->text); free(l);
    return kind;
}

typedef struct { End end; uint64_t id; size_t n; char *text; } Out;
THREAD out_work(void *arg) {   // a client that does not read must not hold up the window
    Out *o = arg;
    static Lock one; static int made;
    lock_on(&g_lock); if (!made) { lock_init(&one); made = 1; } lock_off(&g_lock);
    lock_on(&one);
    for (size_t at = 0; at < o->n;) { long w = end_write(o->end, o->text + at, o->n - at > 65536 ? 65536 : o->n - at); if (w <= 0) break; at += (size_t)w; }
    lock_off(&one);
    free(o->text); free(o);
    return 0;
}
void vein_agent_reply(uint64_t client, const uint8_t *text, size_t n) {
    if (!g_on) return;
    Out *o = calloc(1, sizeof *o);
    if (!o) return;
    o->end = NO_END; o->id = client; o->n = n + 1; o->text = malloc(n + 1);
    lock_on(&g_lock);
    for (int i = 0; i < MOST_CLIENTS; i++) if (g_all[i].id == client) o->end = g_all[i].end;
    lock_off(&g_lock);
    if (o->end == NO_END || !o->text) { free(o->text); free(o); return; }
    memcpy(o->text, text, n); o->text[n] = '\n';
    if (!thread_go(out_work, o)) { free(o->text); free(o); }
}

void vein_agent_drop(uint64_t client) {
    if (!g_on) return;
    lock_on(&g_lock);
    for (int i = 0; i < MOST_CLIENTS; i++) if (g_all[i].id == client) {
#ifdef _WIN32
        CancelIoEx(g_all[i].end, NULL); DisconnectNamedPipe(g_all[i].end);
#else
        shutdown(g_all[i].end, SHUT_RDWR);
#endif
    }
    lock_off(&g_lock);
}

// ---- the go-between

static End dial(void) {
#ifdef _WIN32
    wchar_t name[300]; pipe_name(name, 300);
    for (int i = 0; i < 5; i++) {
        // The far side may learn who is calling, but not act as them.
        HANDLE p = CreateFileW(name, GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING, FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, NULL);
        if (p != INVALID_HANDLE_VALUE || GetLastError() != ERROR_PIPE_BUSY) return p;
        WaitNamedPipeW(name, 500);
    }
    return NO_END;
#else
    struct sockaddr_un a; socket_name(&a);
    int s = socket(AF_UNIX, SOCK_STREAM, 0);
    if (s >= 0 && connect(s, (struct sockaddr *)&a, sizeof a) == 0) return s;
    if (s >= 0) close(s);
    return NO_END;
#endif
}

static void start_vein(void) {
    if (getenv("VEIN_NO_START")) return; // tests: only ever the Vein that is running
#ifdef _WIN32
    wchar_t me[1024], cmd[1100];
    GetModuleFileNameW(NULL, me, 1024);
    swprintf(cmd, 1100, L"\"%ls\"", me);
    STARTUPINFOW si = { .cb = sizeof si }; PROCESS_INFORMATION pi;
    if (CreateProcessW(me, cmd, NULL, NULL, FALSE, CREATE_BREAKAWAY_FROM_JOB, NULL, NULL, &si, &pi)
        || CreateProcessW(me, cmd, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) { CloseHandle(pi.hThread); CloseHandle(pi.hProcess); }
#else
    char me[2048] = "/proc/self/exe";
#ifdef __APPLE__
    if (!vein_mac_self(me, sizeof me)) return;
#endif
    if (fork() == 0) { setsid(); int z = open("/dev/null", O_RDWR); dup2(z, 0); dup2(z, 1); dup2(z, 2); execl(me, "vein", (char *)NULL); _exit(1); }
#endif
}

#ifdef _WIN32
#define NAP(ms) Sleep(ms)
static long std_read(void *b, size_t n) { DWORD got = 0; return ReadFile(GetStdHandle(STD_INPUT_HANDLE), b, (DWORD)n, &got, NULL) ? (long)got : -1; }
static long std_write(const void *b, size_t n) { DWORD got = 0; return WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), b, (DWORD)n, &got, NULL) ? (long)got : -1; }
#else
#define NAP(ms) usleep((ms) * 1000)
static long std_read(void *b, size_t n) { return read(0, b, n); }
static long std_write(const void *b, size_t n) { return write(1, b, n); }
#endif

THREAD back_work(void *arg) {
    End e = *(End *)arg;
    char b[65536];
    for (long r; (r = end_read(e, b, sizeof b)) > 0;) for (long at = 0; at < r;) { long w = std_write(b + at, (size_t)(r - at)); if (w <= 0) exit(0); at += w; }
    exit(0);
}

static End reach(int start) {
    End e = dial();
    if (e == NO_END && start) { start_vein(); for (int i = 0; i < 100 && e == NO_END; i++) { NAP(150); e = dial(); } }
    return e;
}

// Joins standard input and output to a running Vein, starting one if needed. Returns when either ends.
int32_t vein_agent_relay(void) {
    static End e;
    e = reach(1);
    if (e == NO_END || !thread_go(back_work, &e)) return 1;
    char b[65536];
    for (long r; (r = std_read(b, sizeof b)) > 0;) for (long at = 0; at < r;) { long w = end_write(e, b + at, (size_t)(r - at)); if (w <= 0) return 0; at += w; }
    NAP(300);   // lets the last answer through
    return 0;
}

// Sends `text` (whole lines) and copies back lines until `answers` have come. For the command line.
int32_t vein_agent_once(const uint8_t *text, size_t n, uint32_t answers, uint8_t *out, size_t cap, uint64_t *len) {
    *len = 0;
    End e = reach(1);
    if (e == NO_END) return 0;
    size_t at = 0;
    for (size_t k = 0; k < n;) { long w = end_write(e, text + k, n - k); if (w <= 0) return 0; k += (size_t)w; }
    while (answers && at < cap) { long r = end_read(e, out + at, cap - at < 65536 ? cap - at : 65536); if (r <= 0) break; for (long i = 0; i < r; i++) if (out[at + (size_t)i] == '\n' && answers) answers--; at += (size_t)r; }
    end_close(e);
    *len = at;
    return 1;
}
void vein_agent_print(const uint8_t *t, size_t n) {
#ifdef _WIN32
    if (GetFileType(GetStdHandle(STD_OUTPUT_HANDLE)) == FILE_TYPE_UNKNOWN) AttachConsole(ATTACH_PARENT_PROCESS);
#endif
    for (size_t at = 0; at < n;) { long w = std_write(t + at, n - at); if (w <= 0) return; at += (size_t)w; }
}
