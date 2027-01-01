// What the quick search bar needs of Windows: the Start menu's list, whose window was in front, and
// Vein going on without a window. The bar itself and its shortcut are Blood's.
#ifndef COBJMACROS
#define COBJMACROS
#endif
#include <windows.h>
#include <dwmapi.h>
#include <objbase.h>
#include <process.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

// ---- programs: everything in the Start menu, those from the Store too

static SRWLOCK g_lock = SRWLOCK_INIT;
static char *g_list; static size_t g_len; static int g_new; static volatile LONG g_state; // 0 never asked, 1 looking, 2 known, 3 not to be had
static ULONGLONG g_when;

static unsigned __stdcall list_programs(void *arg) {
    (void)arg;
    enum { ROOM = 512 * 1024 };
    char *out = malloc(ROOM); size_t len = 0;
    IShellItem *dir = NULL, *one = NULL; IEnumShellItems *all = NULL;
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (out && SUCCEEDED(SHCreateItemFromParsingName(L"shell:AppsFolder", NULL, &IID_IShellItem, (void **)&dir))
        && SUCCEEDED(IShellItem_BindToHandler(dir, NULL, &BHID_EnumItems, &IID_IEnumShellItems, (void **)&all)))
        while (IEnumShellItems_Next(all, 1, &one, NULL) == S_OK) {
            PWSTR name = NULL, id = NULL;
            if (SUCCEEDED(IShellItem_GetDisplayName(one, SIGDN_NORMALDISPLAY, &name)) && SUCCEEDED(IShellItem_GetDisplayName(one, SIGDN_PARENTRELATIVEPARSING, &id))
                && !wcschr(name, L'|') && !wcschr(name, L'\n')) {
                char n[800], p[2400];
                if (WideCharToMultiByte(CP_UTF8, 0, name, -1, n, sizeof n, NULL, NULL) && WideCharToMultiByte(CP_UTF8, 0, id, -1, p, sizeof p, NULL, NULL)) {
                    int k = snprintf(out + len, ROOM - len, "%s|shell:AppsFolder\\%s\n", n, p);
                    if (k > 0 && len + (size_t)k < ROOM) len += (size_t)k;
                }
            }
            CoTaskMemFree(name); CoTaskMemFree(id); IShellItem_Release(one);
        }
    if (all) IEnumShellItems_Release(all);
    if (dir) IShellItem_Release(dir);
    CoUninitialize();
    AcquireSRWLockExclusive(&g_lock);
    if (len) { free(g_list); g_list = out; g_len = len; g_new = 1; out = NULL; }
    ReleaseSRWLockExclusive(&g_lock);
    free(out);
    InterlockedExchange(&g_state, len || g_list ? 2 : 3);
    return 0;
}

// Hands over a list once, and looks again when the last look was a while ago.
int32_t vein_programs(uint8_t *out, size_t cap, uint64_t *len) {
    *len = 0;
    LONG st = g_state;
    if (st != 1 && (!g_when || GetTickCount64() - g_when > 30000)) {
        g_when = GetTickCount64();
        InterlockedExchange(&g_state, 1);
        HANDLE t = (HANDLE)_beginthreadex(NULL, 0, list_programs, NULL, 0, NULL);
        if (t) CloseHandle(t); else InterlockedExchange(&g_state, 3);
        if (st == 3) return 0;
    }
    AcquireSRWLockExclusive(&g_lock);
    if (g_new && g_len <= cap) { memcpy(out, g_list, g_len); *len = g_len; g_new = 0; }
    ReleaseSRWLockExclusive(&g_lock);
    return st == 3 ? 0 : g_state == 2 ? 2 : 1;
}

// ---- the window in front, and starting with Windows

static HWND g_before;
static HANDLE g_call;

// A test run has a home of its own, and leaves the person's Windows as it is.
static DWORD apart(wchar_t *to, DWORD n) { to[0] = 0; DWORD k = GetEnvironmentVariableW(L"VEIN_HOME", to, n); return k < n ? k : 0; }

static int start_with_windows(int yes) {
    static const wchar_t KEY[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    wchar_t home[1024], exe[1000], line[1020];
    if (apart(home, 1024)) return 1;
    if (!yes) { LSTATUS s = RegDeleteKeyValueW(HKEY_CURRENT_USER, KEY, L"Vein"); return s == ERROR_SUCCESS || s == ERROR_FILE_NOT_FOUND; }
    DWORD k = GetModuleFileNameW(NULL, exe, 1000);
    if (!k || k >= 1000) return 0;
    swprintf(line, 1020, L"\"%ls\" --quiet", exe);
    return RegSetKeyValueW(HKEY_CURRENT_USER, KEY, L"Vein", REG_SZ, line, (DWORD)((wcslen(line) + 1) * sizeof *line)) == ERROR_SUCCESS;
}

// The signal a second start gives the Vein that waits without a window.
static void call_name(wchar_t *to, size_t n) {
    wchar_t home[1024]; uint32_t h = 2166136261u;
    apart(home, 1024);
    for (wchar_t *c = home; *c; c++) h = (h ^ (uint32_t)*c) * 16777619u;
    swprintf(to, n, L"Local\\VeinWaits-%08x", (unsigned)h);
}

int32_t vein_quick(uint32_t what, uint64_t host) {
    HWND w = (HWND)(uintptr_t)host; wchar_t name[64];
    switch (what) {
    case 1: { DWORD round = 2; return DwmSetWindowAttribute(w, 33 /* corners, Windows 11 */, &round, sizeof round) == S_OK; }
    case 2: { HWND f = GetForegroundWindow(); if (f != w) g_before = f; return 1; }
    case 3: { // only if nothing else was picked meanwhile
        HWND f = GetForegroundWindow(), to = g_before; DWORD pid = 0;
        g_before = NULL;
        if (f) GetWindowThreadProcessId(f, &pid);
        return to && IsWindow(to) && f != to && (!f || f == w || pid == GetCurrentProcessId()) ? SetForegroundWindow(to) != 0 : 0;
    }
    case 4: return start_with_windows(1);
    case 5: return start_with_windows(0);
    case 8: call_name(name, 64); if (!g_call) g_call = CreateEventW(NULL, FALSE, FALSE, name); return g_call != NULL;
    case 9: if (g_call) { CloseHandle(g_call); g_call = NULL; } return 1;
    case 10: {
        call_name(name, 64);
        HANDLE e = OpenEventW(EVENT_MODIFY_STATE, FALSE, name);
        if (!e) return 0;
        AllowSetForegroundWindow(ASFW_ANY); // it is this start the person pressed for
        int ok = SetEvent(e) != 0;
        CloseHandle(e);
        return ok;
    }
    case 11: return g_call && WaitForSingleObject(g_call, 0) == WAIT_OBJECT_0;
    default: return 0;
    }
}
