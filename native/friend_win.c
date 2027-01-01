// The mouse carries a friend: its window follows the pointer, stays on a screen, and makes way for a film or a game.
#include <windows.h>
#include <stdint.h>
#include <stdlib.h>
#include <wchar.h>

static HWND g_held; static POINT g_from, g_at; // the pointer when it was picked up, and the window's corner then

static int button_down(void) { return GetAsyncKeyState(GetSystemMetrics(SM_SWAPBUTTON) ? VK_RBUTTON : VK_LBUTTON) < 0; }

// With an unseen owner it never passes for Vein's own window, which a program that asks Vein to close would look for.
static int owned(HWND w) {
    static HWND owner;
    if (!owner) owner = CreateWindowExW(WS_EX_TOOLWINDOW, L"Static", L"", WS_POPUP, 0, 0, 0, 0, NULL, NULL, GetModuleHandleW(NULL), NULL);
    if (owner) SetWindowLongPtrW(w, GWLP_HWNDPARENT, (LONG_PTR)owner);
    return 1;
}

static int keep(HWND w) {
    RECT r; MONITORINFO m = { .cbSize = sizeof m };
    if (!GetWindowRect(w, &r) || !GetMonitorInfoW(MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST), &m)) return 0;
    LONG wide = r.right - r.left, high = r.bottom - r.top, x = r.left, y = r.top;
    if (x > m.rcWork.right - wide) x = m.rcWork.right - wide;
    if (y > m.rcWork.bottom - high) y = m.rcWork.bottom - high;
    if (x < m.rcWork.left) x = m.rcWork.left;
    if (y < m.rcWork.top) y = m.rcWork.top;
    return (x == r.left && y == r.top) || SetWindowPos(w, NULL, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE) != 0;
}

// Something in front fills the screen the friend is on. The desktop itself does too, but that is no film.
static int covered(HWND w) {
    HWND f = GetForegroundWindow(); RECT r; wchar_t kind[64] = L""; MONITORINFO m = { .cbSize = sizeof m };
    HMONITOR on = MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST);
    if (!f || f == w || !IsWindowVisible(f) || MonitorFromWindow(f, MONITOR_DEFAULTTONEAREST) != on) return 0;
    GetClassNameW(f, kind, 64);
    if (!wcscmp(kind, L"Progman") || !wcscmp(kind, L"WorkerW") || !wcscmp(kind, L"#32769")) return 0;
    if (!GetWindowRect(f, &r) || !GetMonitorInfoW(on, &m)) return 0;
    // A maximized window reaches past the edges too where the taskbar hides itself, but it has a title bar.
    if (IsZoomed(f) && (GetWindowLongPtrW(f, GWL_STYLE) & WS_CAPTION) == WS_CAPTION) return 0;
    return r.left <= m.rcMonitor.left && r.top <= m.rcMonitor.top && r.right >= m.rcMonitor.right && r.bottom >= m.rcMonitor.bottom;
}

int32_t vein_friend(uint32_t what, uint64_t host) {
    HWND w = (HWND)(uintptr_t)host; POINT p; RECT r;
    if (!what) return 1;
    if (!IsWindow(w)) return 0;
    switch (what) {
    case 1: return owned(w);
    case 2:
        if (!GetCursorPos(&g_from) || !GetWindowRect(w, &r)) return 0;
        g_at.x = r.left; g_at.y = r.top; g_held = w;
        return 1;
    case 3: {
        if (g_held != w || !button_down() || !GetCursorPos(&p)) { if (g_held == w) g_held = NULL; return 0; }
        SetWindowPos(w, NULL, g_at.x + p.x - g_from.x, g_at.y + p.y - g_from.y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        return 1;
    }
    case 4: return GetCursorPos(&p) && g_held == w && (labs(p.x - g_from.x) > GetSystemMetrics(SM_CXDRAG) || labs(p.y - g_from.y) > GetSystemMetrics(SM_CYDRAG));
    case 5: return keep(w);
    case 6: return !covered(w);
    default: return 0;
    }
}
