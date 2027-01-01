#include "web_win.h"
#include <shellapi.h>
#include <process.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int vein_web_folder(char *out, size_t cap, char *version, size_t vcap);
void vein_web_fetch(uint32_t go);

enum { LOADING = 1, READY = 2, FAILED = 4, NO_ENGINE = 7, MAX_WEBS = 64, IDLE_MS = 60000 };

struct Web {
    uint64_t pane, id;
    HWND host;
    int state, w, h;
    bool shown, back, forward, sized, up;
    char *url, *title, *problem;
};

typedef struct Note { struct Note *next; char text[]; } Note;

static Web *g_web[MAX_WEBS];
static uint64_t g_next = 1;
static CRITICAL_SECTION g_lock;
static bool g_set;
static HWND g_main;
// The running engine. `run` counts starts, so a reader of an old one cannot speak for a new one.
static HANDLE g_proc, g_in, g_job;
static volatile LONG g_run;
static bool g_up;
static volatile bool g_dead; // it ended by itself; the next start clears up
static char g_version[40];
static Note *g_first, *g_last;

static void setup(void) { if (!g_set) { g_set = true; InitializeCriticalSection(&g_lock); } }
static wchar_t *wide(const char *s) { int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0); wchar_t *w = calloc((size_t)n + 1, 2); if (w) MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n); return w; }
static char *narrow(const wchar_t *s) { int n = WideCharToMultiByte(CP_UTF8, 0, s, -1, NULL, 0, NULL, NULL); char *c = calloc((size_t)n + 1, 1); if (c) WideCharToMultiByte(CP_UTF8, 0, s, -1, c, n, NULL, NULL); return c; }
static void put(char **at, const char *s) { char *c = _strdup(s); if (c) { free(*at); *at = c; } }
static Web *of(uint64_t id) { for (int i = 0; i < MAX_WEBS; i++) if (g_web[i] && g_web[i]->id == id) return g_web[i]; return NULL; }

static void tell(const char *line) {
    if (!g_in || g_dead) return;
    size_t n = strlen(line);
    for (size_t at = 0; at < n;) { DWORD k = 0; if (!WriteFile(g_in, line + at, (DWORD)(n - at), &k, NULL) || !k) return; at += k; }
}
static void tell_url(char what, Web *w, const char *more, const char *url) {
    size_t n = strlen(url) + strlen(more) + 64;
    char *s = malloc(n);
    if (!s) return;
    snprintf(s, n, "%c %llu %s%s\n", what, (unsigned long long)w->id, more, url);
    for (char *c = s; c[1]; c++) if (*c == '\n' || *c == '\r') *c = ' ';
    tell(s);
    free(s);
}

// Something for Vein itself: a new tab, a key, an answer. Its loop picks these up.
static void note(char what, const Web *w, const char *text) {
    size_t n = strlen(text) + 40;
    Note *t = malloc(sizeof *t + n);
    if (!t) return;
    t->next = NULL;
    snprintf(t->text, n, "%c %llu %s", what, (unsigned long long)w->pane, text);
    if (g_last) g_last->next = t; else g_first = t;
    g_last = t;
    PostMessageW(g_main, WM_NULL, 0, 0);
}

static void heard(char *s) {
    if (s[0] == 'R') { g_up = true; return; }
    char what = s[0], *q = s + 1;
    Web *w = of(strtoull(q, &q, 10));
    if (!w) return;
    if (*q == ' ') q++;
    if (what == 'n') {
        bool busy = strtol(q, &q, 10) != 0;
        w->back = strtol(q, &q, 10) != 0; w->forward = strtol(q, &q, 10) != 0;
        if (busy) { w->state = LOADING; put(&w->problem, ""); } else if (w->state == LOADING) w->state = READY;
    } else if (what == 'u') put(&w->url, q);
    else if (what == 't') put(&w->title, q);
    else if (what == 'q') { w->state = FAILED; put(&w->problem, "The page stopped working."); }
    else note(what, w, q);
}

typedef struct { HANDLE out; LONG run; } Reader;
static unsigned __stdcall read_out(void *arg) {
    Reader r = *(Reader *)arg;
    free(arg);
    size_t cap = 65536, n = 0;
    char *b = malloc(cap);
    for (DWORD k; b && ReadFile(r.out, b + n, (DWORD)(cap - n - 1), &k, NULL) && k;) {
        n += k;
        size_t from = 0;
        EnterCriticalSection(&g_lock);
        for (size_t i = 0; i < n; i++) if (b[i] == '\n') { b[i] = 0; if (r.run == g_run) heard(b + from); from = i + 1; }
        LeaveCriticalSection(&g_lock);
        memmove(b, b + from, n - from); n -= from;
        if (n + 2 > cap) { cap *= 2; char *x = realloc(b, cap); if (!x) break; b = x; }
    }
    free(b);
    CloseHandle(r.out);
    // Only an engine that ended by itself gets here with its number still current.
    EnterCriticalSection(&g_lock);
    if (r.run == g_run) {
        g_dead = true;
        for (int i = 0; i < MAX_WEBS; i++) if (g_web[i]) { g_web[i]->state = FAILED; put(&g_web[i]->problem, g_up ? "The browser stopped working." : "The browser could not start."); }
    }
    LeaveCriticalSection(&g_lock);
    return 0;
}

// Vein carries the engine's other half in its own file, right after the program. It is written out when
// the copy beside Chromium is missing or from another Vein.
static bool put_library(const wchar_t *to) {
    wchar_t me[1024];
    GetModuleFileNameW(NULL, me, 1024);
    HANDLE f = CreateFileW(me, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (f == INVALID_HANDLE_VALUE) return false;
    const uint8_t *base = (const uint8_t *)GetModuleHandleW(NULL);
    const IMAGE_NT_HEADERS *nt = (const IMAGE_NT_HEADERS *)(base + ((const IMAGE_DOS_HEADER *)base)->e_lfanew);
    const IMAGE_SECTION_HEADER *s = IMAGE_FIRST_SECTION(nt);
    DWORD end = 0, k = 0;
    for (int i = 0; i < nt->FileHeader.NumberOfSections; i++) if (s[i].PointerToRawData + s[i].SizeOfRawData > end) end = s[i].PointerToRawData + s[i].SizeOfRawData;
    uint8_t head[12];
    bool ok = false;
    SetFilePointer(f, (LONG)end, NULL, FILE_BEGIN);
    if (ReadFile(f, head, 12, &k, NULL) && k == 12 && !memcmp(head, "VEINWEB1", 8)) {
        DWORD n; memcpy(&n, head + 8, 4);
        uint8_t *lib = n < 16777216 ? malloc(n) : NULL, *old = NULL;
        if (lib && ReadFile(f, lib, n, &k, NULL) && k == n) {
            HANDLE o = CreateFileW(to, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
            if (o != INVALID_HANDLE_VALUE) {
                if (GetFileSize(o, NULL) == n && (old = malloc(n)) && ReadFile(o, old, n, &k, NULL) && k == n) ok = !memcmp(old, lib, n);
                CloseHandle(o);
            }
            if (!ok) {
                o = CreateFileW(to, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
                if (o != INVALID_HANDLE_VALUE) { ok = WriteFile(o, lib, n, &k, NULL) && k == n; CloseHandle(o); }
                // In use by another Vein: its copy will do.
                else ok = GetFileAttributesW(to) != INVALID_FILE_ATTRIBUTES;
            }
        }
        free(lib); free(old);
    }
    CloseHandle(f);
    return ok;
}

// Looks for a newer Chromium once a day, and only on PCs whose owner fetched it in the first place.
static void look_for_newer(const wchar_t *root) {
    wchar_t p[1200];
    WIN32_FILE_ATTRIBUTE_DATA d;
    FILETIME now;
    _snwprintf(p, 1200, L"%ls\\looked", root);
    GetSystemTimeAsFileTime(&now);
    if (GetFileAttributesExW(p, GetFileExInfoStandard, &d)) {
        uint64_t a = (uint64_t)now.dwHighDateTime << 32 | now.dwLowDateTime, b = (uint64_t)d.ftLastWriteTime.dwHighDateTime << 32 | d.ftLastWriteTime.dwLowDateTime;
        if (a > b && a - b < 864000000000ull) return;
    }
    HANDLE f = CreateFileW(p, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
    if (f != INVALID_HANDLE_VALUE) CloseHandle(f);
    vein_web_fetch(2);
}

// Old versions go once a newer one runs. A folder still in use cannot be renamed, so it stays for next time.
static void drop_older(const wchar_t *root, const char *version) {
    wchar_t p[1200], q[1300];
    WIN32_FIND_DATAW d;
    _snwprintf(p, 1200, L"%ls\\*", root);
    HANDLE h = FindFirstFileW(p, &d);
    if (h == INVALID_HANDLE_VALUE) return;
    wchar_t *keep = wide(version);
    do {
        if (!(d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || d.cFileName[0] == L'.' || !keep || !wcscmp(d.cFileName, keep)) continue;
        size_t n = wcslen(d.cFileName);
        bool old = n > 4 && !wcscmp(d.cFileName + n - 4, L".old");
        if (!old && wcsspn(d.cFileName, L"0123456789.") != n) continue;
        _snwprintf(p, 1200, L"%ls\\%ls", root, d.cFileName);
        _snwprintf(q, 1299, L"%ls%ls", p, old ? L"" : L".old");
        if (!old && !MoveFileW(p, q)) continue;
        q[wcslen(q) + 1] = 0; // the list of names ends with an empty one
        SHFILEOPSTRUCTW op = { .wFunc = FO_DELETE, .pFrom = q, .fFlags = FOF_NO_UI };
        SHFileOperationW(&op);
    } while (FindNextFileW(h, &d));
    free(keep);
    FindClose(h);
}

static bool start(void) {
    if (g_in && !g_dead) return true;
    if (g_in) { CloseHandle(g_in); g_in = NULL; }
    g_dead = false;
    char dir8[1300];
    if (!vein_web_folder(dir8, sizeof dir8, g_version, sizeof g_version)) return false;
    wchar_t *dir = wide(dir8), lib[1400], exe[1400], root[1300], data[1300];
    if (!dir) return false;
    _snwprintf(root, 1300, L"%ls", dir);
    wchar_t *cut = wcsrchr(root, L'\\');
    if (cut) *cut = 0;
    _snwprintf(lib, 1400, L"%ls\\VeinWeb.dll", dir);
    _snwprintf(exe, 1400, L"%ls\\VeinWeb.exe", dir);
    _snwprintf(data, 1300, L"%ls\\data", root);
    // Two Veins cannot share one set of cookies, so the second gets its own.
    wchar_t lockp[1300];
    _snwprintf(lockp, 1300, L"%ls\\in-use", root);
    static HANDLE lock = INVALID_HANDLE_VALUE;
    if (lock == INVALID_HANDLE_VALUE) lock = CreateFileW(lockp, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_FLAG_DELETE_ON_CLOSE, NULL);
    if (lock == INVALID_HANDLE_VALUE) _snwprintf(data, 1300, L"%ls\\data-%lu", root, GetCurrentProcessId());
    CreateDirectoryW(data, NULL);
    SetEnvironmentVariableW(L"VEIN_WEB_DATA", data);

    HANDLE in_r = NULL, in_w = NULL, out_r = NULL, out_w = NULL;
    SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, TRUE };
    bool ok = put_library(lib) && CreatePipe(&in_r, &in_w, &sa, 1048576) && CreatePipe(&out_r, &out_w, &sa, 1048576);
    PROCESS_INFORMATION pi = { 0 };
    if (ok) {
        SetHandleInformation(in_w, HANDLE_FLAG_INHERIT, 0);
        SetHandleInformation(out_r, HANDLE_FLAG_INHERIT, 0);
        // The engine inherits these two ends and nothing else of ours.
        STARTUPINFOEXW si = { .StartupInfo = { .cb = sizeof si, .dwFlags = STARTF_USESTDHANDLES, .hStdInput = in_r, .hStdOutput = out_w } };
        HANDLE both[2] = { in_r, out_w };
        SIZE_T n = 0;
        InitializeProcThreadAttributeList(NULL, 1, 0, &n);
        si.lpAttributeList = malloc(n);
        ok = si.lpAttributeList && InitializeProcThreadAttributeList(si.lpAttributeList, 1, 0, &n)
            && UpdateProcThreadAttribute(si.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, both, sizeof both, NULL, NULL);
        wchar_t cmd[1500];
        _snwprintf(cmd, 1500, L"\"%ls\"", exe);
        if (!g_job) {
            g_job = CreateJobObjectW(NULL, NULL);
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION li = { 0 };
            li.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(g_job, JobObjectExtendedLimitInformation, &li, sizeof li);
        }
        ok = ok && CreateProcessW(exe, cmd, NULL, NULL, TRUE, EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED, NULL, dir, &si.StartupInfo, &pi);
        free(si.lpAttributeList);
    }
    if (in_r) CloseHandle(in_r);
    if (out_w) CloseHandle(out_w);
    if (ok) {
        AssignProcessToJobObject(g_job, pi.hProcess);
        ResumeThread(pi.hThread);
        CloseHandle(pi.hThread);
        if (g_proc) CloseHandle(g_proc);
        g_proc = pi.hProcess;
        g_in = in_w;
        g_up = false;
        Reader *r = malloc(sizeof *r);
        if (r) {
            *r = (Reader){ out_r, InterlockedIncrement(&g_run) };
            uintptr_t t = _beginthreadex(NULL, 0, read_out, r, 0, NULL);
            if (t) CloseHandle((HANDLE)t);
        }
        look_for_newer(root);
        drop_older(root, g_version);
    } else {
        if (in_w) CloseHandle(in_w);
        if (out_r) CloseHandle(out_r);
    }
    free(dir);
    return ok;
}

static void stop(DWORD wait) {
    if (!g_in) return;
    EnterCriticalSection(&g_lock);
    InterlockedIncrement(&g_run);
    CloseHandle(g_in);
    g_in = NULL;
    LeaveCriticalSection(&g_lock);
    // It writes its cookies on the way out.
    if (g_proc && wait) WaitForSingleObject(g_proc, wait);
}

static bool any(void) { for (int i = 0; i < MAX_WEBS; i++) if (g_web[i]) return true; return false; }
// With no page open the engine leaves after a minute. A newer version, if one came, runs next time.
static void CALLBACK idle(HWND h, UINT m, UINT_PTR id, DWORD t) { (void)m; (void)t; KillTimer(h, id); if (!any()) stop(0); }

static void show_up(Web *w) {
    char more[80];
    snprintf(more, sizeof more, "%llu %d %d ", (unsigned long long)(uintptr_t)w->host, w->w, w->h);
    tell_url('o', w, more, w->url);
}

Web *web_open(uint64_t pane, HWND host, HWND main, const wchar_t *url) {
    setup();
    g_main = main;
    int at = 0;
    while (at < MAX_WEBS && g_web[at]) at++;
    Web *w = at < MAX_WEBS ? calloc(1, sizeof *w) : NULL;
    if (!w) return NULL;
    w->pane = pane; w->id = g_next++; w->host = host; w->w = 800; w->h = 600; w->state = LOADING;
    w->url = narrow(url); w->title = _strdup(""); w->problem = _strdup("");
    EnterCriticalSection(&g_lock);
    g_web[at] = w;
    LeaveCriticalSection(&g_lock);
    if (!vein_web_folder(NULL, 0, NULL, 0)) w->state = NO_ENGINE;
    else if (!start()) { w->state = FAILED; put(&w->problem, "The browser could not start."); }
    return w;
}

void web_size(Web *w, int width, int height, bool shown) {
    w->up = shown;
    if (w->state == NO_ENGINE) return;
    if (!w->sized) { w->sized = true; w->w = width; w->h = height; w->shown = shown; show_up(w); return; }
    if (width == w->w && height == w->h && shown == w->shown) return;
    w->w = width; w->h = height; w->shown = shown;
    char s[80];
    snprintf(s, sizeof s, "s %llu %d %d %d\n", (unsigned long long)w->id, width, height, shown);
    tell(s);
}

// Asked on every turn of Vein's loop, so this is also where a failed page makes way for the words about it.
int web_state(Web *w) {
    bool up = w->sized && w->shown && w->state != FAILED && w->state != NO_ENGINE;
    if (up != w->up) { w->up = up; ShowWindow(w->host, up ? SW_SHOWNOACTIVATE : SW_HIDE); }
    return w->state;
}

void web_command(Web *w, uint32_t what) {
    static const char *const verbs[] = { "b %llu\n", "f %llu\n", "r %llu\n", "x %llu\n", "z %llu +\n", "z %llu -\n", "z %llu 0\n", "i %llu\n" };
    if (what < 10 || what > 17) return;
    char s[64];
    snprintf(s, sizeof s, verbs[what - 10], (unsigned long long)w->id);
    tell(s);
}

void web_give(Web *w, char *paths) { for (char *c = paths; *c; c++) if (*c == '\n') *c = '|'; tell_url('h', w, "", paths); }

void web_go(Web *w, const wchar_t *url) {
    char *u = narrow(url);
    if (!u) return;
    EnterCriticalSection(&g_lock);
    put(&w->url, u);
    put(&w->problem, "");
    w->state = LOADING;
    LeaveCriticalSection(&g_lock);
    tell_url('g', w, "", u);
    free(u);
}

const char *web_url(const Web *w) { return w->url ? w->url : ""; }
const char *web_title(const Web *w) { return w->title ? w->title : ""; }
const char *web_problem(const Web *w) { return w->problem ? w->problem : ""; }
void web_hold(bool on) { if (!g_set) return; if (on) EnterCriticalSection(&g_lock); else LeaveCriticalSection(&g_lock); }
bool web_can(const Web *w, bool forward) { return forward ? w->forward : w->back; }

void web_close(Web *w) {
    char s[40];
    snprintf(s, sizeof s, "c %llu\n", (unsigned long long)w->id);
    if (w->sized) tell(s);
    EnterCriticalSection(&g_lock);
    for (int i = 0; i < MAX_WEBS; i++) if (g_web[i] == w) g_web[i] = NULL;
    LeaveCriticalSection(&g_lock);
    free(w->url); free(w->title); free(w->problem); free(w);
    if (!any() && g_in) SetTimer(g_main, 0x7e1b, IDLE_MS, idle);
}

void vein_web_end(void) { if (g_set) stop(3000); }

// The next thing a page asked of Vein: "KIND PANE TEXT". 0 when there is none.
int32_t vein_web_next(uint8_t *out, size_t cap, uint64_t *len) {
    *len = 0;
    if (!g_set) return 0;
    EnterCriticalSection(&g_lock);
    Note *t = g_first;
    if (t) { g_first = t->next; if (!g_first) g_last = NULL; }
    LeaveCriticalSection(&g_lock);
    if (!t) return 0;
    // Most of Vein's own keys lead to something typed in Vein, so the keyboard comes along. Going back or
    // reloading leaves it with the page.
    if (t->text[0] == 'k') {
        char *q = strchr(t->text + 2, ' ');
        int k = q ? atoi(q + 1) : 0;
        if (k != VK_LEFT && k != VK_RIGHT && k != VK_F5 && k != 'R' && k != VK_OEM_PLUS && k != VK_OEM_MINUS && k != '0') { SetForegroundWindow(g_main); SetFocus(g_main); }
    }
    size_t n = strlen(t->text);
    if (n > cap) n = cap;
    memcpy(out, t->text, n);
    *len = n;
    free(t);
    return 1;
}

// Asks a page's developer tools something. The answer comes back through vein_web_next as "a".
void vein_web_ask(uint64_t pane, const uint8_t *p, size_t n) {
    char *json = calloc(n + 1, 1);
    if (!json) return;
    memcpy(json, p, n);
    for (int i = 0; i < MAX_WEBS; i++) if (g_web[i] && g_web[i]->pane == pane && g_web[i]->sized) { tell_url('d', g_web[i], "", json); break; }
    free(json);
}
