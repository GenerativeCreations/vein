// Windows pieces: known folders, recycle bin, file clipboard, and "sessions".
//
// A session fills a pane with something Windows draws. Vein's own picture is composed above
// ordinary child windows, so a session lives in a borderless window that Vein owns and keeps
// exactly over the pane. Owned windows stay above their owner and minimise with it.
#include <windows.h>
#include <commctrl.h>
#include <mfplay.h>
#include <mferror.h>
#include <objbase.h>
#include <propvarutil.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shlwapi.h>
#include <tlhelp32.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <dwmapi.h>
#include <winioctl.h>
#include <process.h>
#include "player.h"
#include "web_win.h"

enum { MEDIA = 1, PREVIEW = 2, APP = 3, WEB = 4 };
enum { NONE = 0, LOADING = 1, PLAYING = 2, PAUSED = 3, FAILED = 4, OUTSIDE = 5, ENDED = 6 };
enum { MAX_SESSIONS = 64, MAX_BEFORE = 1024 };

typedef struct Session Session;
typedef struct Doc Doc;
typedef struct { IMFPMediaPlayerCallback face; LONG refs; Session *s; } Events;

struct Session {
    uint64_t id;
    uint32_t kind;
    int state;
    HWND host;              // our borderless window
    RECT at;                // where the pane is, in client pixels of the main window
    bool shown, placed;
    // media
    IMFPMediaPlayer *player;
    Events *events;
    bool has_video;
    void *own;              // Vein's own player, when the system's cannot
    bool swap;              // the system's has given up
    uint32_t volume;        // thousandths plus one, or 0 when nobody has set it
    char *file;             // the path, for the own player
    Doc *doc;
    Web *web;
    // app
    HANDLE process;
    bool own_frame;         // draws its own title bar, so its frame stays
    DWORD pid;
    HWND guest;
    LONG_PTR guest_style, guest_ex;
    ULONGLONG started;
    wchar_t exe[MAX_PATH];
    HWND before[MAX_BEFORE];
    int before_n;
};

void vein_session_close(uint64_t id);
void vein_give_ready(HWND main);

static HWND g_main;
static Session *g_all[MAX_SESSIONS];

static wchar_t *wide(const uint8_t *p, size_t n) {
    int len = n ? MultiByteToWideChar(CP_UTF8, 0, (const char *)p, (int)n, NULL, 0) : 0;
    wchar_t *w = calloc((size_t)len + 2, sizeof *w);
    if (w && len) MultiByteToWideChar(CP_UTF8, 0, (const char *)p, (int)n, w, len);
    return w;
}

static size_t put_utf8(uint8_t *out, size_t cap, size_t at, const wchar_t *w) {
    int need = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
    if (need <= 1 || at + (size_t)need > cap) return at;
    WideCharToMultiByte(CP_UTF8, 0, w, -1, (char *)out + at, need, NULL, NULL);
    return at + (size_t)need - 1;
}

static Session *find(uint64_t id) {
    for (int i = 0; i < MAX_SESSIONS; i++) if (g_all[i] && g_all[i]->id == id) return g_all[i];
    return NULL;
}

// ---- keeping sessions over their panes

static void arrange(Session *s) {
    if (!s->placed) return;
    POINT o = { 0, 0 };
    ClientToScreen(g_main, &o);
    int x = o.x + s->at.left, y = o.y + s->at.top;
    int w = s->at.right - s->at.left, h = s->at.bottom - s->at.top;
    if (w < 1) w = 1;
    if (h < 1) h = 1;
    bool show = s->shown && !IsIconic(g_main) && IsWindowVisible(g_main);
    if (s->kind == APP) {
        if (!s->guest || !IsWindow(s->guest)) return;
        if (s->own_frame) {
            // Such a window has invisible edges outside what is seen; those hang over the pane's sides.
            RECT all, seen;
            if (GetWindowRect(s->guest, &all) && SUCCEEDED(DwmGetWindowAttribute(s->guest, DWMWA_EXTENDED_FRAME_BOUNDS, &seen, sizeof seen))
                && seen.left - all.left < 40 && all.right - seen.right < 40 && all.bottom - seen.bottom < 40 && seen.top - all.top < 40) {
                x -= seen.left - all.left; y -= seen.top - all.top;
                w += seen.left - all.left + all.right - seen.right; h += seen.top - all.top + all.bottom - seen.bottom;
            }
        }
        // Asynchronous, so a program that has hung cannot hang Vein.
        SetWindowPos(s->guest, NULL, x, y, w, h,
            SWP_ASYNCWINDOWPOS | SWP_NOZORDER | SWP_NOACTIVATE | (show ? SWP_SHOWWINDOW : SWP_HIDEWINDOW));
        return;
    }
    if (s->kind == MEDIA && !s->has_video) show = false;
    if (s->kind == PREVIEW && !s->host) return;
    // When the window in front hides, Windows may bring some other program forward; Vein goes first.
    if (!show && GetForegroundWindow() == s->host) SetForegroundWindow(g_main);
    SetWindowPos(s->host, NULL, x, y, w, h, (s->kind == PREVIEW ? SWP_ASYNCWINDOWPOS : 0) | SWP_NOZORDER | SWP_NOACTIVATE | (show ? SWP_SHOWWINDOW : SWP_HIDEWINDOW));
    if (s->web) web_size(s->web, w, h, show);
    if (s->player && s->has_video) IMFPMediaPlayer_UpdateVideo(s->player);
    if (s->own && show) InvalidateRect(s->host, NULL, FALSE);
}

static LRESULT CALLBACK main_watch(HWND h, UINT m, WPARAM w, LPARAM l, UINT_PTR id, DWORD_PTR ref) {
    (void)ref;
    LRESULT r = DefSubclassProc(h, m, w, l);
    if (m == WM_WINDOWPOSCHANGED || m == WM_SHOWWINDOW)
        for (int i = 0; i < MAX_SESSIONS; i++) if (g_all[i]) arrange(g_all[i]);
    if (m == WM_NCDESTROY) RemoveWindowSubclass(h, main_watch, id);
    return r;
}

static LRESULT CALLBACK host_proc(HWND h, UINT m, WPARAM w, LPARAM l) {
    Session *s = (Session *)GetWindowLongPtrW(h, GWLP_USERDATA);
    if (m == WM_ERASEBKGND) return 1;
    if (m == WM_PAINT) {
        PAINTSTRUCT ps;
        HDC dc = BeginPaint(h, &ps);
        RECT r;
        GetClientRect(h, &r);
        if (s && s->player && s->has_video) IMFPMediaPlayer_UpdateVideo(s->player);
        else if (s && s->own) vein_player()->paint(s->own, dc);
        else FillRect(dc, &r, (HBRUSH)GetStockObject(BLACK_BRUSH));
        EndPaint(h, &ps);
        return 0;
    }
    // Alt+F4 in a page, or a program that ends every window: Vein closes, and saves what is open first.
    if (m == WM_CLOSE) { PostMessageW(g_main, WM_CLOSE, 0, 0); return 0; }
    // Clicking a film must not take the keyboard away from Vein.
    if (m == WM_MOUSEACTIVATE && s && s->kind == MEDIA) return MA_NOACTIVATE;
    if (m == WM_LBUTTONUP && s && s->own) { vein_player()->order(s->own, s->state == PLAYING ? 2 : 1, 0); return 0; }
    if (m == WM_LBUTTONUP && s && s->player) {
        if (s->state == PLAYING) IMFPMediaPlayer_Pause(s->player); else IMFPMediaPlayer_Play(s->player);
        return 0;
    }
    if (m == WM_PRINTCLIENT && s && s->own) { vein_player()->paint(s->own, (HDC)w); return 0; }
    return DefWindowProcW(h, m, w, l);
}

int32_t vein_ready(uint64_t hwnd) {
    g_main = (HWND)(uintptr_t)hwnd;
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (!g_main || !IsWindow(g_main)) return 0;
    WNDCLASSW c = { .lpfnWndProc = host_proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"VeinPane", .hCursor = LoadCursorW(NULL, IDC_ARROW) };
    RegisterClassW(&c);
    SetWindowSubclass(g_main, main_watch, 1, 0);
    vein_give_ready(g_main);
    return 1;
}

// ---- folders, bin, shell

static size_t known(uint8_t *out, size_t cap, size_t at, const GUID *id, const char *kind, const char *name, const wchar_t *tail, const char *look) {
    PWSTR p = NULL;
    if (SUCCEEDED(SHGetKnownFolderPath(id, 0, NULL, &p))) {
        size_t head = strlen(kind) + strlen(name) + 2;
        if (at + head + 8 < cap) {
            at += (size_t)snprintf((char *)out + at, cap - at, "%s|%s|", kind, name);
            at = put_utf8(out, cap, at, p);
            at = put_utf8(out, cap, at, tail);
            if (look[0] && at + strlen(look) + 2 < cap) at += (size_t)snprintf((char *)out + at, cap - at, "|%s", look);
            if (at + 1 < cap) out[at++] = '\n';
        }
    }
    CoTaskMemFree(p);
    return at;
}

uint64_t vein_places(uint8_t *out, size_t cap) {
    size_t at = 0;
    at = known(out, cap, at, &FOLDERID_Profile, "house", "Home", L"", "");
    at = known(out, cap, at, &FOLDERID_Desktop, "folder", "Desktop", L"", "desktop");
    at = known(out, cap, at, &FOLDERID_Documents, "folder", "Documents", L"", "documents");
    at = known(out, cap, at, &FOLDERID_Downloads, "folder", "Downloads", L"", "downloads");
    at = known(out, cap, at, &FOLDERID_Pictures, "folder", "Pictures", L"", "pictures");
    at = known(out, cap, at, &FOLDERID_Music, "folder", "Music", L"", "music");
    at = known(out, cap, at, &FOLDERID_Videos, "folder", "Videos", L"", "movies");
    at = known(out, cap, at, &FOLDERID_CommonPrograms, "folder", "Apps", L"", "apps");
    // A test run keeps its settings apart from the person's own.
    // Asked of Windows itself: the C library's copy of the environment is not set up in this program.
    wchar_t apart[1024] = L"";
    DWORD len = GetEnvironmentVariableW(L"VEIN_HOME", apart, 1024);
    if (len > 0 && len < 1024) {
        at += (size_t)snprintf((char *)out + at, cap - at, "config|config|");
        at = put_utf8(out, cap, at, apart);
        at = put_utf8(out, cap, at, L"\\settings.txt");
        if (at + 1 < cap) out[at++] = '\n';
    } else {
        at = known(out, cap, at, &FOLDERID_RoamingAppData, "config", "Settings", L"\\Vein\\settings.txt", "");
    }
    if (at + 60 < cap) at += (size_t)snprintf((char *)out + at, cap - at, "trash|Recycle Bin|shell:RecycleBinFolder\n");
    at = known(out, cap, at, &FOLDERID_SkyDrive, "folder", "OneDrive", L"", "cloud");
    // "This PC" and "Network" are no folders, so Explorer shows them.
    SYSTEM_POWER_STATUS power; wchar_t pc[MAX_COMPUTERNAME_LENGTH + 1] = L"This PC"; DWORD size = MAX_COMPUTERNAME_LENGTH + 1;
    GetComputerNameW(pc, &size);
    bool lap = GetSystemPowerStatus(&power) && power.BatteryFlag != 255 && !(power.BatteryFlag & 128);
    wchar_t row[300];
    _snwprintf(row, 300, L"drive|%ls|shell:MyComputerFolder|%ls\n", pc, lap ? L"laptop" : L"computer");
    at = put_utf8(out, cap, at, row);
    DWORD mask = GetLogicalDrives();
    for (int i = 0; i < 26; i++) {
        if (!(mask & (1u << i))) continue;
        wchar_t root[4] = { (wchar_t)(L'A' + i), L':', L'\\', 0 }, label[128] = L"";
        UINT type = GetDriveTypeW(root);
        // Asking an empty card reader or a sleeping network drive for its name can stall.
        if (type == DRIVE_FIXED) GetVolumeInformationW(root, label, 127, NULL, NULL, NULL, NULL, 0);
        bool loose = type == DRIVE_REMOVABLE || type == DRIVE_CDROM;
        _snwprintf(row, 300, L"drive|%ls%ls%lc:|%ls|%ls%ls\n", label, label[0] ? L" " : L"", L'A' + i, root,
            type == DRIVE_REMOTE ? L"net" : type == DRIVE_CDROM ? L"disc" : type == DRIVE_REMOVABLE ? L"usb" : L"disk", loose ? L"|out" : L"");
        at = put_utf8(out, cap, at, row);
    }
    return put_utf8(out, cap, at, L"drive|Network|shell:NetworkPlacesFolder|network\n");
}

uint64_t vein_disks(void) { return GetLogicalDrives(); }

// Ejecting: nobody else may be using the disk, then its files are let go of, then the disk itself.
static volatile LONG g_out; static wchar_t g_out_disk;
static unsigned __stdcall out_with_it(void *arg) {
    (void)arg;
    wchar_t dev[8]; DWORD n; bool ok = false;
    _snwprintf(dev, 8, L"\\\\.\\%lc:", g_out_disk);
    wchar_t root[4] = { g_out_disk, L':', L'\\', 0 };
    bool disc = GetDriveTypeW(root) == DRIVE_CDROM;
    HANDLE h = CreateFileW(dev, disc ? GENERIC_READ : GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
    if (h != INVALID_HANDLE_VALUE) {
        for (int i = 0; i < 10 && !ok; i++) { if (i) Sleep(300); ok = DeviceIoControl(h, FSCTL_LOCK_VOLUME, NULL, 0, NULL, 0, &n, NULL); }
        if (ok) {
            PREVENT_MEDIA_REMOVAL free_it = { FALSE };
            ok = DeviceIoControl(h, FSCTL_DISMOUNT_VOLUME, NULL, 0, NULL, 0, &n, NULL);
            DeviceIoControl(h, IOCTL_STORAGE_MEDIA_REMOVAL, &free_it, sizeof free_it, NULL, 0, &n, NULL);
            ok = ok && DeviceIoControl(h, IOCTL_STORAGE_EJECT_MEDIA, NULL, 0, NULL, 0, &n, NULL);
        }
        CloseHandle(h);
    }
    InterlockedExchange(&g_out, ok ? 2 : 3);
    return 0;
}
void vein_eject(const uint8_t *p, size_t n) {
    if (g_out == 1) return;
    if (n < 2 || n > 3 || p[1] != ':' || p[0] < 'A' || p[0] > 'Z') { g_out = 3; return; }
    g_out_disk = p[0];
    InterlockedExchange(&g_out, 1);
    uintptr_t h = _beginthreadex(NULL, 0, out_with_it, NULL, 0, NULL);
    if (h) CloseHandle((HANDLE)h); else InterlockedExchange(&g_out, 3);
}
int32_t vein_ejected(void) { LONG was = g_out; if (was != 1) g_out = 0; return was; }
// What others share is OneDrive's own business on Windows; it has no list to ask for.
void vein_shared_ask(void) {}
int32_t vein_shared(uint8_t *out, size_t cap, uint64_t *len) { (void)out; (void)cap; *len = 0; return 0; }

static int32_t shell_do(const uint8_t *p, size_t n, const wchar_t *verb, ULONG mask) {
    wchar_t *w = wide(p, n);
    if (!w) return 0;
    wchar_t dir[MAX_PATH] = L"";
    if (wcslen(w) < MAX_PATH) { wcscpy(dir, w); PathRemoveFileSpecW(dir); }
    SHELLEXECUTEINFOW x = { .cbSize = sizeof x, .fMask = mask, .hwnd = g_main, .lpVerb = verb, .lpFile = w, .lpDirectory = dir[0] ? dir : NULL, .nShow = SW_SHOWNORMAL };
    BOOL ok = ShellExecuteExW(&x);
    free(w);
    return ok ? 1 : 0;
}

int32_t vein_open(const uint8_t *p, size_t n) {
    // The Recycle Bin is Explorer's own place: hand it over without waiting for a window.
    if (n > 6 && !memcmp(p, "shell:", 6) && (n < 17 || memcmp(p, "shell:AppsFolder\\", 17))) {
        wchar_t cmd[MAX_PATH + 64], win[MAX_PATH]; STARTUPINFOW si = { sizeof si }; PROCESS_INFORMATION pi;
        if (n > 40 || !GetWindowsDirectoryW(win, MAX_PATH)) return 0;
        _snwprintf(cmd, MAX_PATH + 64, L"\"%ls\\explorer.exe\" %.*hs", win, (int)n, (const char *)p);
        if (!CreateProcessW(NULL, cmd, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) return 0;
        CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
        return 1;
    }
    return shell_do(p, n, NULL, SEE_MASK_NOASYNC);
}
int32_t vein_properties(const uint8_t *p, size_t n) { return shell_do(p, n, L"properties", SEE_MASK_INVOKEIDLIST); }

// Browsers and mail programs write down where a file came from, in a stream beside it. Zone 3 is the internet.
// The new version takes this program's name. A running program can be renamed but not removed, so the
// old one waits beside it under another name and goes the next time Vein starts.
static int own_names(wchar_t *exe, wchar_t *old) {
    DWORD k = GetModuleFileNameW(NULL, exe, 1000);
    if (!k || k >= 1000) return 0;
    swprintf(old, 1040, L"%ls.old", exe);
    return 1;
}
void vein_renew_tidy(void) { wchar_t exe[1000], old[1040]; if (own_names(exe, old)) DeleteFileW(old); }
int32_t vein_renew_put(const uint8_t *p, size_t n) {
    wchar_t exe[1000], old[1040], new[1040], *from = wide(p, n);
    int ok = 0;
    if (from && own_names(exe, old)) {
        swprintf(new, 1040, L"%ls.new", exe);
        if (CopyFileW(from, new, FALSE)) {
            DeleteFileW(old);
            if (MoveFileExW(exe, old, MOVEFILE_REPLACE_EXISTING)) {
                ok = MoveFileExW(new, exe, 0) != 0;
                if (!ok) MoveFileExW(old, exe, 0);
            }
            if (!ok) DeleteFileW(new);
        }
    }
    free(from);
    return ok;
}
int32_t vein_renew_can(void) {
    wchar_t exe[1000], old[1040], new[1040], gone[1040];
    if (!own_names(exe, old)) return 0;
    swprintf(new, 1040, L"%ls.new", exe);
    swprintf(gone, 1040, L"%ls.try", exe);
    HANDLE f = CreateFileW(new, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (f == INVALID_HANDLE_VALUE) return 0;
    CloseHandle(f);
    // Some folders let a file be made but not renamed or removed, and the old program has to step aside.
    int ok = MoveFileExW(new, gone, MOVEFILE_REPLACE_EXISTING) != 0;
    if (!DeleteFileW(ok ? gone : new)) ok = 0;
    return ok;
}
void vein_renew_open(const uint8_t *p, size_t n) {
    wchar_t exe[1000], old[1040], line[6000], *at = wide(p, n);
    if (!own_names(exe, old)) { free(at); return; }
    size_t k = at ? wcslen(at) : 0;
    if (k && k < 4000 && !wcschr(at, L'"')) swprintf(line, 6000, L"\"%ls\" \"%ls%ls\"", exe, at, at[k - 1] == L'\\' ? L"\\" : L"");
    else swprintf(line, 6000, L"\"%ls\"", exe);
    free(at);
    STARTUPINFOW s = { .cb = sizeof s }; PROCESS_INFORMATION i;
    if (CreateProcessW(exe, line, NULL, NULL, FALSE, 0, NULL, NULL, &s, &i)) { CloseHandle(i.hThread); CloseHandle(i.hProcess); }
}
void vein_carry_mark(const uint8_t *a, size_t n, const uint8_t *b, size_t m) {
    wchar_t *from = wide(a, n), *to = wide(b, m), at[2100];
    char v[8192]; DWORD k = 0, w;
    if (from && to && wcslen(from) < 2000 && wcslen(to) < 2000) {
        swprintf(at, 2100, L"%ls:Zone.Identifier", from);
        HANDLE f = CreateFileW(at, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL);
        if (f != INVALID_HANDLE_VALUE) { if (!ReadFile(f, v, sizeof v, &k, NULL)) k = 0; CloseHandle(f); }
        if (k) {
            swprintf(at, 2100, L"%ls:Zone.Identifier", to);
            f = CreateFileW(at, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
            if (f != INVALID_HANDLE_VALUE) { WriteFile(f, v, k, &w, NULL); CloseHandle(f); }
        }
    }
    free(from); free(to);
}
int32_t vein_from_web(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n), at[2100];
    char b[1024] = ""; DWORD k = 0;
    if (!w || wcslen(w) > 2000) { free(w); return 0; }
    swprintf(at, 2100, L"%ls:Zone.Identifier", w);
    free(w);
    HANDLE f = CreateFileW(at, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL);
    if (f == INVALID_HANDLE_VALUE) return 0;
    if (!ReadFile(f, b, sizeof b - 1, &k, NULL)) k = 0;
    b[k] = 0;
    CloseHandle(f);
    const char *z = strstr(b, "ZoneId=");
    return z && atoi(z + 7) >= 3;
}

// Windows keeps no date for arriving in a folder. A download, a copy and a new file are made where they are,
// so for those the date of making is it. A file moved on the same disk brings its old one.
int64_t vein_added(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n);
    WIN32_FILE_ATTRIBUTE_DATA d;
    BOOL ok = w && GetFileAttributesExW(w, GetFileExInfoStandard, &d);
    free(w);
    if (!ok) return 0;
    int64_t t = (int64_t)((uint64_t)d.ftCreationTime.dwHighDateTime << 32 | d.ftCreationTime.dwLowDateTime);
    return t > 116444736000000000 ? (t - 116444736000000000) * 100 : 0;
}

int32_t vein_is_away(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n);
    DWORD a = w ? GetFileAttributesW(w) : INVALID_FILE_ATTRIBUTES;
    free(w);
    return a != INVALID_FILE_ATTRIBUTES && (a & (FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS | FILE_ATTRIBUTE_RECALL_ON_OPEN)) != 0;
}

int32_t vein_reveal(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n);
    PIDLIST_ABSOLUTE id = NULL;
    int32_t ok = 0;
    if (w && SUCCEEDED(SHParseDisplayName(w, NULL, &id, 0, NULL))) {
        ok = SUCCEEDED(SHOpenFolderAndSelectItems(id, 0, NULL, 0));
        CoTaskMemFree(id);
    }
    free(w);
    return ok;
}

int32_t vein_clip_put(const uint8_t *p, size_t n, uint32_t cut) {
    if (!OpenClipboard(g_main)) return 0;
    EmptyClipboard();
    if (n == 0) { CloseClipboard(); return 1; }
    wchar_t *w = wide(p, n);
    if (!w) { CloseClipboard(); return 0; }
    size_t len = wcslen(w);
    HGLOBAL h = GlobalAlloc(GHND, sizeof(DROPFILES) + (len + 2) * sizeof(wchar_t));
    int32_t ok = 0;
    if (h) {
        DROPFILES *d = GlobalLock(h);
        d->pFiles = sizeof *d;
        d->fWide = TRUE;
        wchar_t *to = (wchar_t *)(d + 1);
        for (size_t i = 0; i < len; i++) to[i] = w[i] == L'\n' ? 0 : w[i];
        GlobalUnlock(h);
        ok = SetClipboardData(CF_HDROP, h) != NULL;
        HGLOBAL e = GlobalAlloc(GHND, sizeof(DWORD));
        if (e) {
            *(DWORD *)GlobalLock(e) = cut ? 2 /* move */ : 5 /* copy or link */;
            GlobalUnlock(e);
            SetClipboardData(RegisterClipboardFormatW(L"Preferred DropEffect"), e);
        }
    }
    CloseClipboard();
    free(w);
    return ok;
}

int32_t vein_clip_open(const uint8_t *p, size_t n, const uint8_t *t, size_t m) {
    if (!vein_clip_put(p, n, 0) || !OpenClipboard(g_main)) return 0;
    // One path a line, with the line ends Windows' own editors expect.
    wchar_t *w = wide(t, m);
    int32_t ok = 0;
    if (w) {
        size_t len = wcslen(w), at = 0;
        HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, (len * 2 + 1) * sizeof(wchar_t));
        if (h) {
            wchar_t *to = GlobalLock(h);
            for (size_t i = 0; i < len; i++) { if (w[i] == L'\n') to[at++] = L'\r'; to[at++] = w[i]; }
            to[at] = 0;
            GlobalUnlock(h);
            ok = SetClipboardData(CF_UNICODETEXT, h) != NULL;
            if (!ok) GlobalFree(h);
        }
        free(w);
    }
    CloseClipboard();
    return ok;
}

uint64_t vein_clip_get(uint8_t *out, size_t cap, uint32_t *cut) {
    *cut = 0;
    if (!OpenClipboard(g_main)) return 0;
    size_t at = 0;
    HDROP d = GetClipboardData(CF_HDROP);
    if (d) {
        UINT count = DragQueryFileW(d, 0xFFFFFFFF, NULL, 0);
        for (UINT i = 0; i < count; i++) {
            UINT len = DragQueryFileW(d, i, NULL, 0);
            wchar_t *w = calloc(len + 1u, sizeof *w);
            if (!w) break;
            DragQueryFileW(d, i, w, len + 1);
            if (i && at + 1 < cap) out[at++] = '\n';
            at = put_utf8(out, cap, at, w);
            free(w);
        }
        HGLOBAL e = GetClipboardData(RegisterClipboardFormatW(L"Preferred DropEffect"));
        DWORD *v = e ? GlobalLock(e) : NULL;
        if (v) { *cut = (*v & 2) && !(*v & 1); GlobalUnlock(e); }
    }
    CloseClipboard();
    return at;
}

// ---- sound and film

// Spelled out here, so no import library is needed for a system that lacks the player.
static const GUID CALLBACK_ID = { 0x766c8ffb, 0x5fdb, 0x4fea, { 0xa2, 0x8d, 0xb9, 0x12, 0x99, 0x6f, 0x51, 0xbd } };
static const GUID TIME_100NS = { 0 };

static HRESULT STDMETHODCALLTYPE ev_query(IMFPMediaPlayerCallback *t, REFIID id, void **out) {
    if (IsEqualIID(id, &IID_IUnknown) || IsEqualIID(id, &CALLBACK_ID)) { *out = t; InterlockedIncrement(&((Events *)t)->refs); return S_OK; }
    *out = NULL;
    return E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE ev_add(IMFPMediaPlayerCallback *t) { return (ULONG)InterlockedIncrement(&((Events *)t)->refs); }
static ULONG STDMETHODCALLTYPE ev_release(IMFPMediaPlayerCallback *t) {
    LONG n = InterlockedDecrement(&((Events *)t)->refs);
    if (n == 0) free(t);
    return (ULONG)n;
}
static void STDMETHODCALLTYPE ev_on(IMFPMediaPlayerCallback *t, MFP_EVENT_HEADER *e) {
    Session *s = ((Events *)t)->s;
    if (!s) return;
    if (s->swap) return;
    if (FAILED(e->hrEvent)) { s->swap = true; return; }
    switch (e->eEventType) {
    case MFP_EVENT_TYPE_MEDIAITEM_SET: {
        SIZE v = { 0 }, a = { 0 };
        s->has_video = s->player && SUCCEEDED(IMFPMediaPlayer_GetNativeVideoSize(s->player, &v, &a)) && v.cx > 0;
        // Windows plays the sound of an MPEG-2 film and leaves its picture away.
        if (!s->has_video && s->file && vein_is_film(s->file) && vein_player()) { s->swap = true; return; }
        arrange(s);
        break;
    }
    case MFP_EVENT_TYPE_PLAY: s->state = PLAYING; break;
    case MFP_EVENT_TYPE_PAUSE: s->state = PAUSED; break;
    case MFP_EVENT_TYPE_PLAYBACK_ENDED: s->state = ENDED; break;
    default: break;
    }
}
static IMFPMediaPlayerCallbackVtbl ev_table = { ev_query, ev_add, ev_release, ev_on };

typedef HRESULT (STDAPICALLTYPE *CreatePlayer)(LPCWSTR, BOOL, MFP_CREATION_OPTIONS, IMFPMediaPlayerCallback *, HWND, IMFPMediaPlayer **);

static void open_media(Session *s, const wchar_t *path) {
    // Loaded by hand, because the "N" editions of Windows ship without it and Vein must still start.
    HMODULE m = LoadLibraryExW(L"mfplay.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    CreatePlayer make = m ? (CreatePlayer)(void *)GetProcAddress(m, "MFPCreateMediaPlayer") : NULL;
    s->events = calloc(1, sizeof *s->events);
    if (!make || !s->events) { s->swap = true; return; }
    s->events->face.lpVtbl = &ev_table;
    s->events->refs = 1;
    s->events->s = s;
    if (FAILED(make(path, TRUE, MFP_OPTION_NONE, &s->events->face, s->host, &s->player))) s->swap = true;
}

static void drop_player(Session *s) {
    if (s->events) s->events->s = NULL;
    if (s->player) { IMFPMediaPlayer_Shutdown(s->player); IMFPMediaPlayer_Release(s->player); }
    if (s->events) ev_release(&s->events->face);
    s->player = NULL; s->events = NULL;
}

// The system's player would not do, so Vein's own takes the file.
static void open_own(Session *s) {
    const Player *p = vein_player();
    bool still = s->state == PAUSED;
    s->swap = false; s->has_video = false;
    drop_player(s);
    s->own = p && s->file ? p->open(s->file, s->host) : NULL;
    if (!s->own) { s->state = FAILED; return; }
    s->state = LOADING;
    if (s->volume) p->order(s->own, 4, s->volume - 1);
    if (still) p->order(s->own, 2, 0);
}

static uint64_t media_time(Session *s, bool length) {
    PROPVARIANT v;
    PropVariantInit(&v);
    HRESULT r = length ? IMFPMediaPlayer_GetDuration(s->player, &TIME_100NS, &v)
                       : IMFPMediaPlayer_GetPosition(s->player, &TIME_100NS, &v);
    uint64_t ms = SUCCEEDED(r) && (v.vt == VT_I8 || v.vt == VT_UI8) ? v.uhVal.QuadPart / 10000u : 0;
    PropVariantClear(&v);
    return ms;
}

// ---- documents

static const GUID PREVIEW_KEY = { 0x8895b1c6, 0xb41f, 0x4c1c, { 0xa5, 0x62, 0x0d, 0x56, 0x42, 0x50, 0x83, 0x6f } };

static bool init_preview(IPreviewHandler *h, const wchar_t *path) {
    IInitializeWithStream *st = NULL;
    IInitializeWithFile *f = NULL;
    IInitializeWithItem *it = NULL;
    bool ok = false;
    if (SUCCEEDED(IPreviewHandler_QueryInterface(h, &IID_IInitializeWithStream, (void **)&st))) {
        IStream *in = NULL;
        if (SUCCEEDED(SHCreateStreamOnFileEx(path, STGM_READ | STGM_SHARE_DENY_NONE, 0, FALSE, NULL, &in))) {
            ok = SUCCEEDED(IInitializeWithStream_Initialize(st, in, STGM_READ));
            IStream_Release(in);
        }
        IInitializeWithStream_Release(st);
    }
    if (!ok && SUCCEEDED(IPreviewHandler_QueryInterface(h, &IID_IInitializeWithFile, (void **)&f))) {
        ok = SUCCEEDED(IInitializeWithFile_Initialize(f, path, STGM_READ));
        IInitializeWithFile_Release(f);
    }
    if (!ok && SUCCEEDED(IPreviewHandler_QueryInterface(h, &IID_IInitializeWithItem, (void **)&it))) {
        IShellItem *item = NULL;
        if (SUCCEEDED(SHCreateItemFromParsingName(path, NULL, &IID_IShellItem, (void **)&item))) {
            ok = SUCCEEDED(IInitializeWithItem_Initialize(it, item, STGM_READ));
            IShellItem_Release(item);
        }
        IInitializeWithItem_Release(it);
    }
    return ok;
}

// A preview is drawn by some other program, and one of those can hang on a damaged file. So each one
// lives on a thread of its own, with its own window, and Vein never waits for it.
struct Doc {
    LONG refs;
    DWORD thread;
    volatile LONG state, gone;
    HWND volatile host;
    HWND main;
    HANDLE settled;         // set once the preview is up or has failed
    FILETIME begun;
    IPreviewHandler *preview;
    HBITMAP still;          // a picture of the file when no preview exists
    wchar_t path[];
};
// Office programs that drew a preview for Vein, by what is certain about them: they own the preview's window.
static struct { DWORD pid; FILETIME born; } g_office[32];
static volatile LONG g_offices;
static volatile LONG g_docs; // previews whose program has not been let go yet
enum { DOC_FIT = WM_APP + 1, DOC_WAIT = 20000 };

static void doc_let(Doc *d) { if (InterlockedDecrement(&d->refs) == 0) { CloseHandle(d->settled); free(d); } }

static LRESULT CALLBACK doc_proc(HWND h, UINT m, WPARAM w, LPARAM l) {
    Doc *d = (Doc *)GetWindowLongPtrW(h, GWLP_USERDATA);
    if (m == WM_ERASEBKGND) return 1;
    if (m == WM_CLOSE) return 0;
    // Told in a message of its own: Windows refuses calls to other programs while another thread resizes this window.
    if (m == WM_SIZE) { PostMessageW(h, DOC_FIT, 0, 0); return 0; }
    if (m == DOC_FIT) { RECT r; if (d && d->preview && GetClientRect(h, &r)) IPreviewHandler_SetRect(d->preview, &r); return 0; }
    if (m == WM_PAINT) {
        PAINTSTRUCT ps;
        HDC dc = BeginPaint(h, &ps);
        RECT r;
        GetClientRect(h, &r);
        FillRect(dc, &r, (HBRUSH)GetStockObject(BLACK_BRUSH));
        BITMAP b;
        if (d && d->still && GetObjectW(d->still, sizeof b, &b) && b.bmWidth > 0 && b.bmHeight > 0) {
            double kx = (double)r.right / b.bmWidth, ky = (double)r.bottom / b.bmHeight;
            double k = kx < ky ? kx : ky;
            if (k > 1.0) k = 1.0;
            int bw = (int)(b.bmWidth * k), bh = (int)(b.bmHeight * k);
            HDC mem = CreateCompatibleDC(dc);
            HGDIOBJ old = SelectObject(mem, d->still);
            SetStretchBltMode(dc, HALFTONE);
            StretchBlt(dc, (r.right - bw) / 2, (r.bottom - bh) / 2, bw, bh, mem, 0, 0, b.bmWidth, b.bmHeight, SRCCOPY);
            SelectObject(mem, old);
            DeleteDC(mem);
        }
        EndPaint(h, &ps);
        return 0;
    }
    return DefWindowProcW(h, m, w, l);
}

static bool doc_show(Doc *d) {
    wchar_t key[64], id[64];
    DWORD n = 64;
    CLSID cls;
    StringFromGUID2(&PREVIEW_KEY, key, 64);
    const wchar_t *ext = PathFindExtensionW(d->path);
    if (SUCCEEDED(AssocQueryStringW(ASSOCF_INIT_DEFAULTTOSTAR, ASSOCSTR_SHELLEXTENSION, ext, key, id, &n)) && SUCCEEDED(CLSIDFromString(id, &cls))) {
        IPreviewHandler *h = NULL;
        // Another process first: a preview that crashes should not take Vein with it.
        HRESULT r = CoCreateInstance(&cls, NULL, CLSCTX_LOCAL_SERVER, &IID_IPreviewHandler, (void **)&h);
        if (FAILED(r)) r = CoCreateInstance(&cls, NULL, CLSCTX_INPROC_SERVER, &IID_IPreviewHandler, (void **)&h);
        if (SUCCEEDED(r)) {
            RECT rc = { 0, 0, 800, 600 };
            if (init_preview(h, d->path) && SUCCEEDED(IPreviewHandler_SetWindow(h, d->host, &rc)) && SUCCEEDED(IPreviewHandler_DoPreview(h))) { d->preview = h; return true; }
            IPreviewHandler_Unload(h);
            IPreviewHandler_Release(h);
        }
    }
    if (d->gone) return false;
    // No preview: ask for the largest picture Windows can make of the file.
    IShellItemImageFactory *f = NULL;
    if (SUCCEEDED(SHCreateItemFromParsingName(d->path, NULL, &IID_IShellItemImageFactory, (void **)&f))) {
        SIZE want = { 1600, 1600 };
        if (FAILED(IShellItemImageFactory_GetImage(f, want, SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK, &d->still))) d->still = NULL;
        IShellItemImageFactory_Release(f);
    }
    return d->still != NULL;
}

static BOOL CALLBACK note_office(HWND h, LPARAM l) {
    static const wchar_t *const names[] = { L"WINWORD.EXE", L"EXCEL.EXE", L"POWERPNT.EXE" };
    DWORD pid = 0, n = 1024;
    wchar_t path[1024];
    FILETIME born, a, b, c;
    GetWindowThreadProcessId(h, &pid);
    for (LONG i = 0; i < g_offices && i < 32; i++) if (g_office[i].pid == pid) return TRUE;
    HANDLE p = pid == GetCurrentProcessId() ? NULL : OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!p) return TRUE;
    // One that ran before the preview did belongs to the person or to another program.
    if (GetProcessTimes(p, &born, &a, &b, &c) && CompareFileTime(&born, (const FILETIME *)l) >= 0 && QueryFullProcessImageNameW(p, 0, path, &n))
        for (int i = 0; i < 3; i++) if (_wcsicmp(PathFindFileNameW(path), names[i]) == 0) {
            LONG at = InterlockedIncrement(&g_offices) - 1;
            if (at < 32) { g_office[at].born = born; g_office[at].pid = pid; }
        }
    CloseHandle(p);
    return TRUE;
}

static DWORD WINAPI doc_work(void *arg) {
    Doc *d = arg;
    d->thread = GetCurrentThreadId();
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    // It gets its place above Vein only when it is ready: until then nothing ties the two together.
    d->host = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, L"VeinDoc", L"", WS_POPUP | WS_CLIPCHILDREN, 0, 0, 800, 600, NULL, NULL, GetModuleHandleW(NULL), NULL);
    if (d->host) SetWindowLongPtrW(d->host, GWLP_USERDATA, (LONG_PTR)d);
    bool ok = d->host && !d->gone && doc_show(d);
    if (ok) EnumChildWindows(d->host, note_office, (LPARAM)&d->begun);
    if (ok && !d->gone) {
        SetWindowLongPtrW(d->host, GWL_EXSTYLE, WS_EX_TOOLWINDOW);
        SetWindowLongPtrW(d->host, GWLP_HWNDPARENT, (LONG_PTR)d->main);
        InterlockedCompareExchange(&d->state, PLAYING, LOADING);
        SetEvent(d->settled);
        PostMessageW(d->main, WM_NULL, 0, 0);
        for (MSG m; !d->gone && GetMessageW(&m, NULL, 0, 0) > 0;) { TranslateMessage(&m); DispatchMessageW(&m); }
    }
    InterlockedExchange(&d->state, FAILED);
    SetEvent(d->settled);
    if (d->preview) { IPreviewHandler_Unload(d->preview); IPreviewHandler_Release(d->preview); d->preview = NULL; }
    if (d->host) { SetWindowLongPtrW(d->host, GWLP_USERDATA, 0); DestroyWindow(d->host); }
    if (d->still) DeleteObject(d->still);
    CoUninitialize();
    InterlockedDecrement(&g_docs);
    doc_let(d);
    return 0;
}

static BOOL CALLBACK shows_window(HWND h, LPARAM l) {
    DWORD pid = 0;
    GetWindowThreadProcessId(h, &pid);
    if (pid != ((DWORD *)l)[0] || !IsWindowVisible(h)) return TRUE;
    ((DWORD *)l)[1] = 1;
    return FALSE;
}

// Ends the program that hung over this preview. Only one that began after the preview did, that Windows
// started to serve another program rather than a person, and that shows no window.
static void end_helpers(const FILETIME *since) {
    static const wchar_t *const names[] = { L"WINWORD.EXE", L"EXCEL.EXE", L"POWERPNT.EXE", L"VISIO.EXE", L"prevhost.exe" };
    LONG (WINAPI *query)(HANDLE, int, void *, ULONG, ULONG *) = (void *)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationProcess");
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    PROCESSENTRY32W e = { .dwSize = sizeof e };
    if (snap == INVALID_HANDLE_VALUE || !query) return;
    for (BOOL more = Process32FirstW(snap, &e); more; more = Process32NextW(snap, &e)) {
        bool known = false;
        for (int i = 0; i < 5; i++) if (_wcsicmp(e.szExeFile, names[i]) == 0) known = true;
        HANDLE p = known ? OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, FALSE, e.th32ProcessID) : NULL;
        if (!p) continue;
        FILETIME born, a, b, c;
        struct { USHORT n, cap; wchar_t *text; wchar_t room[4096]; } line = { 0 };
        DWORD seen[2] = { e.th32ProcessID, 0 };
        EnumWindows(shows_window, (LPARAM)seen);
        if (GetProcessTimes(p, &born, &a, &b, &c) && CompareFileTime(&born, since) >= 0 && !seen[1]
            && query(p, 60 /* its command line */, &line, sizeof line - 2, NULL) >= 0 && line.text && StrStrIW(line.text, L"-Embedding")) TerminateProcess(p, 1);
        CloseHandle(p);
    }
    CloseHandle(snap);
}

static DWORD WINAPI doc_watch(void *arg) {
    Doc *d = arg;
    if (WaitForSingleObject(d->settled, DOC_WAIT) == WAIT_TIMEOUT) {
        InterlockedExchange(&d->gone, 1);
        InterlockedExchange(&d->state, FAILED);
        PostMessageW(d->main, WM_NULL, 0, 0);
        end_helpers(&d->begun);
    }
    doc_let(d);
    return 0;
}

static void end_previews(void);
static void open_preview(Session *s, const wchar_t *path) {
    static bool set;
    if (!set) {
        WNDCLASSW c = { .lpfnWndProc = doc_proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"VeinDoc", .hCursor = LoadCursorW(NULL, IDC_ARROW) };
        set = RegisterClassW(&c) != 0;
        atexit(end_previews);
    }
    Doc *d = calloc(1, sizeof *d + (wcslen(path) + 1) * sizeof(wchar_t));
    if (!d) { s->state = FAILED; return; }
    wcscpy(d->path, path);
    d->refs = 3; d->state = LOADING; d->main = g_main;
    d->settled = CreateEventW(NULL, TRUE, FALSE, NULL);
    GetSystemTimeAsFileTime(&d->begun);
    s->doc = d;
    InterlockedIncrement(&g_docs);
    HANDLE a = CreateThread(NULL, 0, doc_work, d, 0, NULL), b = CreateThread(NULL, 0, doc_watch, d, 0, NULL);
    if (!a) { InterlockedDecrement(&g_docs); InterlockedExchange(&d->state, FAILED); SetEvent(d->settled); doc_let(d); }
    if (!b) doc_let(d);
    if (a) CloseHandle(a);
    if (b) CloseHandle(b);
}

static void close_preview(Session *s) {
    Doc *d = s->doc;
    s->doc = NULL; s->host = NULL;
    InterlockedExchange(&d->gone, 1);
    if (d->state == PLAYING) { ShowWindowAsync(d->host, SW_HIDE); PostThreadMessageW(d->thread, WM_NULL, 0, 0); }
    doc_let(d);
}

// On the way out: Word and the like stay behind, unseen, unless they are told that the preview is over.
static void end_previews(void) {
    for (int i = 0; i < MAX_SESSIONS; i++) if (g_all[i] && g_all[i]->doc) close_preview(g_all[i]);
    for (int i = 0; i < 60 && g_docs > 0; i++) Sleep(50);
    for (LONG i = 0; i < g_offices && i < 32; i++) {
        HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | SYNCHRONIZE, FALSE, g_office[i].pid);
        FILETIME born, a, b, c;
        DWORD seen[2] = { g_office[i].pid, 0 };
        if (!p) continue;
        if (GetProcessTimes(p, &born, &a, &b, &c) && CompareFileTime(&born, &g_office[i].born) == 0 && WaitForSingleObject(p, 1000) == WAIT_TIMEOUT) {
            EnumWindows(shows_window, (LPARAM)seen);
            if (!seen[1]) TerminateProcess(p, 0);
        }
        CloseHandle(p);
    }
}

// ---- programs

static bool is_app_window(HWND h) {
    if (!IsWindowVisible(h) || GetWindow(h, GW_OWNER)) return false;
    if (GetWindowLongPtrW(h, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) return false;
    RECT r;
    return GetWindowRect(h, &r) && r.right - r.left > 80 && r.bottom - r.top > 60;
}

static BOOL CALLBACK note_window(HWND h, LPARAM l) {
    Session *s = (Session *)l;
    if (s->before_n < MAX_BEFORE && is_app_window(h)) s->before[s->before_n++] = h;
    return TRUE;
}

// True when `pid` is the program we started, or something it started.
static bool descends(DWORD pid, DWORD from) {
    if (!from) return false;
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return pid == from;
    bool yes = false;
    for (int depth = 0; depth < 8 && pid && !yes; depth++) {
        if (pid == from) { yes = true; break; }
        PROCESSENTRY32W e = { .dwSize = sizeof e };
        DWORD up = 0;
        for (BOOL more = Process32FirstW(snap, &e); more; more = Process32NextW(snap, &e))
            if (e.th32ProcessID == pid) { up = e.th32ParentProcessID; break; }
        pid = up;
    }
    CloseHandle(snap);
    return yes;
}

static bool same_program(DWORD pid, const wchar_t *exe) {
    wchar_t path[MAX_PATH];
    DWORD n = MAX_PATH;
    HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    bool yes = p && exe[0] && QueryFullProcessImageNameW(p, 0, path, &n) && _wcsicmp(PathFindFileNameW(path), exe) == 0;
    if (p) CloseHandle(p);
    return yes;
}

static BOOL CALLBACK look_window(HWND h, LPARAM l) {
    Session *s = (Session *)l;
    DWORD pid = 0;
    if (!is_app_window(h)) return TRUE;
    GetWindowThreadProcessId(h, &pid);
    if (pid == GetCurrentProcessId()) return TRUE;
    for (int i = 0; i < s->before_n; i++) if (s->before[i] == h) return TRUE;
    if (!descends(pid, s->pid) && !same_program(pid, s->exe)) return TRUE;
    s->guest = h;
    return FALSE;
}

// The program behind a shortcut, so its window can be recognised by name.
static void target_name(Session *s, const wchar_t *path) {
    wchar_t to[MAX_PATH] = L"";
    IShellLinkW *link = NULL;
    IPersistFile *file = NULL;
    if (_wcsicmp(PathFindExtensionW(path), L".lnk") == 0 && SUCCEEDED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&link))) {
        if (SUCCEEDED(IShellLinkW_QueryInterface(link, &IID_IPersistFile, (void **)&file))) {
            if (SUCCEEDED(IPersistFile_Load(file, path, STGM_READ))) IShellLinkW_GetPath(link, to, MAX_PATH, NULL, 0);
            IPersistFile_Release(file);
        }
        IShellLinkW_Release(link);
    } else if (wcslen(path) < MAX_PATH) wcscpy(to, path);
    wcsncpy(s->exe, PathFindFileNameW(to), MAX_PATH - 1);
}

static void open_app(Session *s, const wchar_t *path) {
    target_name(s, path);
    EnumWindows(note_window, (LPARAM)s);
    wchar_t dir[MAX_PATH] = L"";
    if (wcslen(path) < MAX_PATH && _wcsicmp(PathFindExtensionW(path), L".lnk") != 0) { wcscpy(dir, path); PathRemoveFileSpecW(dir); }
    SHELLEXECUTEINFOW x = { .cbSize = sizeof x, .fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC, .hwnd = g_main, .lpFile = path, .lpDirectory = dir[0] ? dir : NULL, .nShow = SW_SHOWNORMAL };
    if (!ShellExecuteExW(&x)) { s->state = FAILED; return; }
    s->process = x.hProcess;
    s->pid = x.hProcess ? GetProcessId(x.hProcess) : 0;
    s->started = GetTickCount64();
}

static void adopt(Session *s) {
    s->guest_style = GetWindowLongPtrW(s->guest, GWL_STYLE);
    s->guest_ex = GetWindowLongPtrW(s->guest, GWL_EXSTYLE);
    if (s->guest_style & WS_MAXIMIZE) ShowWindowAsync(s->guest, SW_RESTORE);
    // Newer programs paint tabs or tools where the title bar would be. Taking the frame away from
    // those breaks their top row, so they keep it.
    RECT all; POINT top = { 0, 0 };
    s->own_frame = (s->guest_style & WS_CAPTION) == WS_CAPTION && GetWindowRect(s->guest, &all) && ClientToScreen(s->guest, &top) && top.y - all.top < 12;
    LONG_PTR drop = s->own_frame ? WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_MAXIMIZE : WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_MAXIMIZE;
    SetLastError(0);
    SetWindowLongPtrW(s->guest, GWL_STYLE, s->guest_style & ~drop);
    // Windows refuses this for programs running as administrator, and for Store apps.
    if (GetLastError() != 0) { s->guest = NULL; s->state = OUTSIDE; return; }
    SetWindowLongPtrW(s->guest, GWLP_HWNDPARENT, (LONG_PTR)g_main);
    SetWindowPos(s->guest, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
    s->state = PLAYING;
    arrange(s);
}

// Gives the program its own frame back.
static void let_go(Session *s) {
    if (!s->guest || !IsWindow(s->guest)) { s->guest = NULL; return; }
    SetWindowLongPtrW(s->guest, GWLP_HWNDPARENT, 0);
    SetWindowLongPtrW(s->guest, GWL_STYLE, s->guest_style & ~(LONG_PTR)WS_MAXIMIZE);
    SetWindowPos(s->guest, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED | SWP_SHOWWINDOW | SWP_ASYNCWINDOWPOS);
}

static void watch_app(Session *s) {
    if (s->state == LOADING) {
        EnumWindows(look_window, (LPARAM)s);
        if (s->guest) { adopt(s); return; }
        ULONGLONG waited = GetTickCount64() - s->started;
        bool gone = s->process && WaitForSingleObject(s->process, 0) == WAIT_OBJECT_0;
        if (gone && waited > 6000) s->state = ENDED;
        else if (waited > 25000) s->state = OUTSIDE;
    } else if (s->guest && !IsWindow(s->guest)) {
        // A splash screen closes before the real window opens, so look once more.
        s->guest = NULL;
        bool alive = s->process && WaitForSingleObject(s->process, 0) == WAIT_TIMEOUT;
        s->state = alive ? LOADING : ENDED;
        s->started = GetTickCount64();
    }
}

// ---- the calls Blood makes

int32_t vein_session_open(uint64_t id, uint32_t kind, const uint8_t *p, size_t n) {
    vein_session_close(id);
    int slot = 0;
    while (slot < MAX_SESSIONS && g_all[slot]) slot++;
    wchar_t *path = wide(p, n);
    Session *s = slot < MAX_SESSIONS && path ? calloc(1, sizeof *s) : NULL;
    if (!s) { free(path); return 0; }
    s->id = id;
    s->kind = kind;
    s->state = LOADING;
    g_all[slot] = s;
    if (kind != APP && kind != PREVIEW) {
        s->host = CreateWindowExW(WS_EX_TOOLWINDOW, L"VeinPane", L"", WS_POPUP | WS_CLIPCHILDREN, 0, 0, 800, 600, g_main, NULL, GetModuleHandleW(NULL), NULL);
        if (!s->host) { s->state = FAILED; free(path); return 1; }
        SetWindowLongPtrW(s->host, GWLP_USERDATA, (LONG_PTR)s);
    }
    if (kind == MEDIA) { s->file = calloc(n + 1, 1); if (s->file) memcpy(s->file, p, n); open_media(s, path); }
    else if (kind == PREVIEW) open_preview(s, path);
    else if (kind == WEB) { s->web = web_open(id, s->host, g_main, path); if (!s->web) s->state = FAILED; }
    else open_app(s, path);
    free(path);
    return 1;
}

void vein_session_place(uint64_t id, float x, float y, float w, float h, uint32_t shown) {
    Session *s = find(id);
    if (!s) return;
    float k = (float)GetDpiForWindow(g_main) / 96.0f;
    RECT r = { (LONG)(x * k + 0.5f), (LONG)(y * k + 0.5f), (LONG)((x + w) * k + 0.5f), (LONG)((y + h) * k + 0.5f) };
    if (s->placed && s->shown == (shown != 0) && EqualRect(&r, &s->at)) return;
    // A hidden session keeps its last size, so showing it again does not make it lay out twice.
    if (shown || !s->placed) s->at = r;
    s->shown = shown != 0;
    s->placed = true;
    arrange(s);
}

int32_t vein_session_state(uint64_t id, uint64_t *at, uint64_t *len) {
    *at = 0;
    *len = 0;
    Session *s = find(id);
    if (!s) return NONE;
    if (s->kind == APP) watch_app(s);
    if (s->web) return web_state(s->web);
    if (s->doc) {
        s->state = s->doc->state;
        if (s->state == PLAYING && !s->host) { s->host = s->doc->host; arrange(s); }
        else if (s->state != PLAYING) s->host = NULL;
    }
    if (s->swap) open_own(s);
    if (s->own) {
        int32_t film = 0;
        s->state = vein_player()->state(s->own, at, len, &film);
        if (s->has_video != (film != 0)) { s->has_video = film != 0; arrange(s); }
        return s->state;
    }
    if (s->player && s->state != FAILED) {
        *len = media_time(s, true);
        *at = s->state == ENDED ? *len : media_time(s, false);
        if (*len && *at > *len) *len = *at; // some films say they are shorter than they are
    }
    return s->state;
}

void vein_session_command(uint64_t id, uint32_t what, uint64_t value) {
    Session *s = find(id);
    if (!s) return;
    if (s->kind == MEDIA && what == 4) s->volume = (uint32_t)value + 1;
    if (s->own) vein_player()->order(s->own, what, value);
    if (s->player) {
        if (what == 1) {
            if (s->state == ENDED) IMFPMediaPlayer_Stop(s->player);
            IMFPMediaPlayer_Play(s->player);
        } else if (what == 2) IMFPMediaPlayer_Pause(s->player);
        else if (what == 3) {
            PROPVARIANT v = { .vt = VT_I8 };
            v.hVal.QuadPart = (LONGLONG)(value * 10000u);
            IMFPMediaPlayer_SetPosition(s->player, &TIME_100NS, &v);
        } else if (what == 4) IMFPMediaPlayer_SetVolume(s->player, (float)value / 1000.0f);
    }
    if (s->web) web_command(s->web, what);
    if (what == 5 && s->guest) SetForegroundWindow(s->guest);
    if (what == 6 && s->guest) { let_go(s); s->guest = NULL; s->state = OUTSIDE; }
}

// Where a web pane is now: address, title, whether it can go back and forward, and what went wrong, one per line.
uint64_t vein_web_info(uint64_t id, uint8_t *out, size_t cap) {
    Session *s = find(id);
    if (!s || !s->web || cap < 8) return 0;
    web_hold(true);
    int n = snprintf((char *)out, cap, "%s\n%s\n%d%d\n%s", web_url(s->web), web_title(s->web), web_can(s->web, false), web_can(s->web, true), web_problem(s->web));
    web_hold(false);
    return n < 0 ? 0 : (size_t)n < cap ? (size_t)n : cap - 1;
}

void vein_web_go(uint64_t id, const uint8_t *p, size_t n) {
    Session *s = find(id);
    wchar_t *w = wide(p, n);
    if (s && s->web && w) web_go(s->web, w);
    free(w);
}

// The files a page asked for, one a line. None means the person changed their mind.
void vein_web_give(uint64_t id, const uint8_t *p, size_t n) {
    Session *s = find(id);
    char *t = calloc(n + 1, 1);
    if (t && n) memcpy(t, p, n);
    if (s && s->web && t) web_give(s->web, t);
    free(t);
}

void vein_session_close(uint64_t id) {
    for (int i = 0; i < MAX_SESSIONS; i++) {
        Session *s = g_all[i];
        if (!s || s->id != id) continue;
        g_all[i] = NULL;
        if (s->web) web_close(s->web);
        drop_player(s);
        if (s->own) vein_player()->close(s->own);
        free(s->file);
        if (s->doc) close_preview(s);
        if (s->guest) {
            // Closed the polite way, with its frame back, so it can ask about unsaved work.
            HWND g = s->guest;
            let_go(s);
            PostMessageW(g, WM_CLOSE, 0, 0);
        }
        if (s->process) CloseHandle(s->process);
        if (s->host) { SetWindowLongPtrW(s->host, GWLP_USERDATA, 0); DestroyWindow(s->host); }
        free(s);
    }
}

/* Adds the windows lying over the panes to a picture of Vein's own drawing. PrintWindow asks them
   to draw themselves, so nothing else that is on the screen can get into it. */
int32_t vein_picture(const uint8_t *p, size_t n) {
    typedef struct { uint32_t version; void *debug; BOOL quiet, codecs; } Start;
    HWND top = g_main;
    RECT r;
    if (!top || IsIconic(top) || !GetClientRect(top, &r) || r.right < 1 || r.bottom < 1) return 0;
    HMODULE m = LoadLibraryExW(L"gdiplus.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!m) return 0;
    int (WINAPI *startup)(ULONG_PTR *, const Start *, void *) = (void *)GetProcAddress(m, "GdiplusStartup");
    int (WINAPI *load)(const WCHAR *, void **) = (void *)GetProcAddress(m, "GdipCreateBitmapFromFile");
    int (WINAPI *bits)(void *, HBITMAP *, uint32_t) = (void *)GetProcAddress(m, "GdipCreateHBITMAPFromBitmap");
    int (WINAPI *from)(HBITMAP, HPALETTE, void **) = (void *)GetProcAddress(m, "GdipCreateBitmapFromHBITMAP");
    int (WINAPI *save)(void *, const WCHAR *, const CLSID *, const void *) = (void *)GetProcAddress(m, "GdipSaveImageToFile");
    int (WINAPI *dispose)(void *) = (void *)GetProcAddress(m, "GdipDisposeImage");
    void (WINAPI *shut)(ULONG_PTR) = (void *)GetProcAddress(m, "GdiplusShutdown");
    int32_t ok = 0;
    ULONG_PTR token = 0;
    Start s = { 1, NULL, FALSE, FALSE };
    if (startup && load && bits && from && save && dispose && shut && startup(&token, &s, NULL) == 0) {
        static const CLSID png = { 0x557cf406, 0x1a04, 0x11d3, { 0x9a, 0x73, 0x00, 0x00, 0xf8, 0x1e, 0xf3, 0x2e } };
        HDC screen = GetDC(NULL), mem = CreateCompatibleDC(screen);
        HBITMAP bmp = NULL;
        void *img = NULL;
        WCHAR *to = wide(p, n);
        bool drew = to && load(to, &img) == 0 && bits(img, &bmp, 0xff000000) == 0;
        if (img) dispose(img);
        img = NULL;
        HGDIOBJ old = bmp ? SelectObject(mem, bmp) : NULL;
        // Films, documents, pages and programs are windows of their own lying over their panes.
        POINT o = { 0, 0 };
        ClientToScreen(top, &o);
        for (int i = 0; drew && i < MAX_SESSIONS; i++) {
            HWND h = !g_all[i] ? NULL : g_all[i]->kind == APP ? g_all[i]->guest : g_all[i]->host;
            RECT q;
            if (!h || !IsWindowVisible(h) || IsHungAppWindow(h) || !GetWindowRect(h, &q)) continue;
            HDC part = CreateCompatibleDC(screen);
            HBITMAP b = CreateCompatibleBitmap(screen, q.right - q.left, q.bottom - q.top);
            HGDIOBJ was = SelectObject(part, b);
            if (PrintWindow(h, part, 2)) BitBlt(mem, q.left - o.x, q.top - o.y, q.right - q.left, q.bottom - q.top, part, 0, 0, SRCCOPY);
            SelectObject(part, was);
            DeleteObject(b);
            DeleteDC(part);
        }
        if (old) SelectObject(mem, old);
        if (drew && to && from(bmp, NULL, &img) == 0) ok = save(img, to, &png, NULL) == 0;
        if (img) dispose(img);
        free(to);
        if (bmp) DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(NULL, screen);
        shut(token);
    }
    FreeLibrary(m);
    return ok;
}
