// Vein and the windows of other programs: their Open and Save windows, files dragged out of Vein and
// into it, and being what opens when a folder is opened. Nothing is put inside another program: Vein
// looks at the window from outside and writes a path in its name box, as a person would.
#ifndef COBJMACROS
#define COBJMACROS
#endif
#include <windows.h>
#include <objbase.h>
#include <process.h>
#include <ole2.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

enum { NO_ASK = 0, OPEN = 1, SAVE = 2, FOLDER = 3 };
static HWND g_main, g_ask, g_edit;
static int g_kind;
static WINDOWPLACEMENT g_before;
static RECT g_put;
static bool g_moved;

static wchar_t *wide(const uint8_t *p, size_t n) {
    int len = n ? MultiByteToWideChar(CP_UTF8, 0, (const char *)p, (int)n, NULL, 0) : 0;
    wchar_t *w = calloc((size_t)len + 2, sizeof *w);
    if (w && len) MultiByteToWideChar(CP_UTF8, 0, (const char *)p, (int)n, w, len);
    return w;
}
static uint64_t narrow(const wchar_t *w, uint8_t *out, size_t cap) {
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
    if (n <= 1 || (size_t)n > cap) return 0;
    WideCharToMultiByte(CP_UTF8, 0, w, -1, (char *)out, n, NULL, NULL);
    return (uint64_t)n - 1;
}

// ---- another program's Open or Save window

static bool is_class(HWND h, const wchar_t *name) { wchar_t c[64] = L""; GetClassNameW(h, c, 64); return _wcsicmp(c, name) == 0; }
typedef struct { const wchar_t *name; int id; HWND got; } Look;
static BOOL CALLBACK look_child(HWND h, LPARAM l) {
    Look *k = (Look *)l;
    if (!is_class(h, k->name) || !IsWindowVisible(h) || (k->id && GetDlgCtrlID(h) != k->id)) return TRUE;
    k->got = h;
    return FALSE;
}
static HWND inside(HWND h, const wchar_t *name, int id) { Look k = { name, id, NULL }; if (h) EnumChildWindows(h, look_child, (LPARAM)&k); return k.got; }

// Older Save windows are built like Open windows; only their button says which one it is. (English only:
// in another language such a window is taken for Open, and only its folder cannot be filled in.)
static bool says_save(HWND d) {
    wchar_t t[40] = L"";
    DWORD_PTR r = 0;
    SendMessageTimeoutW(GetDlgItem(d, IDOK), WM_GETTEXT, 39, (LPARAM)t, SMTO_ABORTIFHUNG, 300, &r);
    return StrStrIW(t[0] == L'&' ? t + 1 : t, L"Save") == (t[0] == L'&' ? t + 1 : t);
}

// The box a file window takes its answer from, and which sort of window it is.
static HWND name_box(HWND d, int *kind) {
    if (!GetDlgItem(d, IDOK)) return NULL;
    HWND combo = GetDlgItem(d, 1148), edit = GetDlgItem(d, 1152);
    if (combo && IsWindowVisible(combo)) { *kind = says_save(d) ? SAVE : OPEN; return is_class(combo, L"Edit") ? combo : inside(combo, L"Edit", 0); }
    bool files = inside(d, L"DUIViewWndClassName", 0) || inside(d, L"SHELLDLL_DefView", 0);
    if (!files) return NULL;
    if (edit && IsWindowVisible(edit) && is_class(edit, L"Edit")) {
        HWND types = GetDlgItem(d, 1136);
        *kind = types && IsWindowVisible(types) ? says_save(d) ? SAVE : OPEN : FOLDER;
        return edit;
    }
    *kind = SAVE;
    return inside(d, L"Edit", 1001);
}

static BOOL CALLBACK look_top(HWND h, LPARAM l) {
    (void)l;
    if (!IsWindowVisible(h) || IsIconic(h) || !is_class(h, L"#32770")) return TRUE;
    DWORD pid = 0;
    GetWindowThreadProcessId(h, &pid);
    if (pid == GetCurrentProcessId() || IsHungAppWindow(h)) return TRUE;
    int kind = 0;
    HWND box = name_box(h, &kind);
    if (!box) return TRUE;
    g_ask = h; g_edit = box; g_kind = kind;
    return FALSE;
}

static void put_back(void) {
    RECT now;
    // Left alone when the person has moved Vein meanwhile.
    if (g_moved && GetWindowRect(g_main, &now) && EqualRect(&now, &g_put)) {
        if (g_before.showCmd == SW_SHOWMINIMIZED) g_before.showCmd = SW_SHOWMINNOACTIVE;
        else if (g_before.showCmd != SW_SHOWMAXIMIZED) g_before.showCmd = SW_SHOWNOACTIVATE;
        SetWindowPlacement(g_main, &g_before);
    }
    g_moved = false;
}

// Which kind of file window another program has open now, 0 for none. `out` says "window|program".
int32_t vein_ask_find(uint64_t main, uint8_t *out, size_t cap, uint64_t *len) {
    *len = 0;
    g_main = (HWND)(uintptr_t)main;
    HWND was = g_ask;
    g_ask = NULL; g_edit = NULL; g_kind = NO_ASK;
    EnumWindows(look_top, 0);
    if (was && g_ask != was) put_back();
    if (!g_ask) return NO_ASK;
    DWORD pid = 0, n = 1024;
    wchar_t path[1024] = L"", name[200] = L"", all[300];
    GetWindowThreadProcessId(g_ask, &pid);
    HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (p) { if (!QueryFullProcessImageNameW(p, 0, path, &n)) path[0] = 0; CloseHandle(p); }
    n = 200;
    if (!path[0] || FAILED(AssocQueryStringW(ASSOCF_INIT_BYEXENAME | ASSOCF_VERIFY, ASSOCSTR_FRIENDLYAPPNAME, path, NULL, name, &n)) || !name[0]) { wcsncpy(name, PathFindFileNameW(path), 199); PathRemoveExtensionW(name); }
    for (wchar_t *c = name; *c; c++) if (*c == L'|' || *c < 32) *c = L' ';
    swprintf(all, 300, L"%llu|%ls", (unsigned long long)(uintptr_t)g_ask, name);
    *len = narrow(all, out, cap);
    return g_kind;
}

// Puts Vein next to that window without taking the keyboard: in the wider space beside it, after
// moving the file window to the edge when neither side has room.
void vein_ask_beside(void) {
    enum { LEAST = 620, GAP = 8 };
    RECT d;
    if (!g_ask || !g_main || g_moved || !GetWindowRect(g_ask, &d)) return;
    MONITORINFO m = { .cbSize = sizeof m };
    if (!GetMonitorInfoW(MonitorFromWindow(g_ask, MONITOR_DEFAULTTONEAREST), &m)) return;
    RECT w = m.rcWork;
    int least = MulDiv(LEAST, (int)GetDpiForWindow(g_ask), 96), wide_ask = d.right - d.left;
    int left = d.left - w.left, right = w.right - d.right;
    if (left < least && right < least && w.right - w.left - wide_ask >= least) {
        SetWindowPos(g_ask, NULL, w.right - wide_ask, d.top, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        left = w.right - wide_ask - w.left; right = 0;
    }
    int room = left > right ? left : right;
    g_before.length = sizeof g_before;
    if (!GetWindowPlacement(g_main, &g_before)) return;
    if (IsIconic(g_main) || IsZoomed(g_main)) ShowWindow(g_main, SW_SHOWNOACTIVATE);
    int tall = d.bottom - d.top, high = MulDiv(640, (int)GetDpiForWindow(g_ask), 96);
    if (tall < high) tall = high;
    if (tall > w.bottom - w.top) tall = w.bottom - w.top;
    int top = d.top + tall > w.bottom ? w.bottom - tall : d.top < w.top ? w.top : d.top;
    // Just under the file window in the pile, which is above the program that opened it.
    if (room >= least) {
        int across = room - GAP, most = MulDiv(1100, (int)GetDpiForWindow(g_ask), 96);
        if (across > most) across = most;
        int x = left > right ? w.left + left - GAP - across : d.right + GAP;
        SetWindowPos(g_main, g_ask, x, top, across, tall, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    } else SetWindowPos(g_main, g_ask, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    g_moved = GetWindowRect(g_main, &g_put);
}

static bool set_text(HWND e, const wchar_t *t) { DWORD_PTR r = 0; return SendMessageTimeoutW(e, WM_SETTEXT, 0, (LPARAM)t, SMTO_ABORTIFHUNG, 1500, &r) && r; }

// Writes the paths (one a line) into the window's name box and brings it forward. Pressing Open or
// Save stays with the person. For Save the path is a folder, and the name already in the box is kept.
int32_t vein_ask_fill(const uint8_t *p, size_t n) {
    if (!g_ask || !IsWindow(g_ask) || !g_edit || !IsWindow(g_edit)) return 0;
    wchar_t *w = wide(p, n);
    size_t len = w ? wcslen(w) : 0;
    wchar_t *all = w ? calloc(len * 2 + 600, sizeof *all) : NULL;
    bool ok = false;
    if (all) {
        if (g_kind == SAVE) {
            wchar_t name[520] = L"";
            DWORD_PTR r = 0;
            SendMessageTimeoutW(g_edit, WM_GETTEXT, 519, (LPARAM)name, SMTO_ABORTIFHUNG, 1500, &r);
            swprintf(all, len + 540, L"%ls%ls%ls", w, len && w[len - 1] == L'\\' ? L"" : L"\\", PathFindFileNameW(name));
        } else if (wcschr(w, L'\n')) {
            for (wchar_t *at = w; *at;) {
                size_t k = wcscspn(at, L"\n");
                if (all[0]) wcscat(all, L" ");
                wcscat(all, L"\""); wcsncat(all, at, k); wcscat(all, L"\"");
                at += k; if (*at) at++;
            }
        } else wcscpy(all, w);
        ok = set_text(g_edit, all);
        if (ok) SetForegroundWindow(g_ask);
    }
    free(all); free(w);
    return ok;
}

// ---- dragging

typedef struct { uint64_t len; wchar_t *paths; POINT at; int how; } Dropped;
static Dropped g_drop;
static bool g_own; // the files being dragged came from Vein
typedef struct { IDropTarget face; bool files; } Target;

static bool has_files(IDataObject *o) { FORMATETC f = { CF_HDROP, NULL, DVASPECT_CONTENT, -1, TYMED_HGLOBAL }; return o && IDataObject_QueryGetData(o, &f) == S_OK; }
static HRESULT STDMETHODCALLTYPE t_query(IDropTarget *t, REFIID id, void **out) { if (IsEqualIID(id, &IID_IUnknown) || IsEqualIID(id, &IID_IDropTarget)) { *out = t; return S_OK; } *out = NULL; return E_NOINTERFACE; }
static ULONG STDMETHODCALLTYPE t_ref(IDropTarget *t) { (void)t; return 1; }
// Files from another program are copied. Only a drag that began in Vein may move them, and Vein does that itself.
static DWORD effect(const Target *t, DWORD can) { return !t->files ? DROPEFFECT_NONE : can & DROPEFFECT_COPY ? DROPEFFECT_COPY : can & DROPEFFECT_LINK ? DROPEFFECT_LINK : DROPEFFECT_NONE; }
static HRESULT STDMETHODCALLTYPE t_enter(IDropTarget *t, IDataObject *o, DWORD keys, POINTL at, DWORD *e) { (void)keys; (void)at; ((Target *)t)->files = has_files(o); *e = effect((Target *)t, *e); return S_OK; }
static HRESULT STDMETHODCALLTYPE t_over(IDropTarget *t, DWORD keys, POINTL at, DWORD *e) { (void)keys; (void)at; *e = effect((Target *)t, *e); return S_OK; }
static HRESULT STDMETHODCALLTYPE t_leave(IDropTarget *t) { (void)t; return S_OK; }
static HRESULT STDMETHODCALLTYPE t_drop(IDropTarget *t, IDataObject *o, DWORD keys, POINTL at, DWORD *e) {
    FORMATETC f = { CF_HDROP, NULL, DVASPECT_CONTENT, -1, TYMED_HGLOBAL };
    STGMEDIUM m;
    *e = effect((Target *)t, *e);
    if (*e == DROPEFFECT_NONE || IDataObject_GetData(o, &f, &m) != S_OK) { *e = DROPEFFECT_NONE; return S_OK; }
    HDROP d = m.hGlobal;
    size_t need = 2;
    UINT count = DragQueryFileW(d, 0xFFFFFFFF, NULL, 0);
    for (UINT i = 0; i < count; i++) need += DragQueryFileW(d, i, NULL, 0) + 1u;
    wchar_t *all = calloc(need, sizeof *all);
    for (UINT i = 0; all && i < count; i++) { size_t k = wcslen(all); if (i) all[k++] = L'\n'; DragQueryFileW(d, i, all + k, (UINT)(need - k)); }
    ReleaseStgMedium(&m);
    free(g_drop.paths);
    g_drop.paths = all;
    g_drop.at = (POINT){ at.x, at.y };
    ScreenToClient(g_main, &g_drop.at);
    g_drop.how = g_own && !(keys & MK_CONTROL) ? 2 : 1;
    PostMessageW(g_main, WM_NULL, 0, 0);
    return S_OK;
}
static IDropTargetVtbl t_table = { t_query, t_ref, t_ref, t_enter, t_over, t_leave, t_drop };
static Target g_target = { { &t_table }, false };

void vein_give_ready(HWND main) { g_main = main; if (SUCCEEDED(OleInitialize(NULL))) RegisterDragDrop(main, &g_target.face); }

// Files let go over Vein: 1 copy them, 2 move them, 0 none.
int32_t vein_drop_take(uint8_t *out, size_t cap, uint64_t *len, float *x, float *y) {
    *len = 0;
    if (!g_drop.paths) return 0;
    float k = (float)GetDpiForWindow(g_main) / 96.0f;
    *x = (float)g_drop.at.x / k; *y = (float)g_drop.at.y / k;
    *len = narrow(g_drop.paths, out, cap);
    free(g_drop.paths); g_drop.paths = NULL;
    return *len ? g_drop.how : 0;
}

static HRESULT STDMETHODCALLTYPE s_query(IDropSource *t, REFIID id, void **out) { if (IsEqualIID(id, &IID_IUnknown) || IsEqualIID(id, &IID_IDropSource)) { *out = t; return S_OK; } *out = NULL; return E_NOINTERFACE; }
static ULONG STDMETHODCALLTYPE s_ref(IDropSource *t) { (void)t; return 1; }
static HRESULT STDMETHODCALLTYPE s_go_on(IDropSource *t, BOOL escape, DWORD keys) { (void)t; return escape || (keys & MK_RBUTTON) ? DRAGDROP_S_CANCEL : keys & MK_LBUTTON ? S_OK : DRAGDROP_S_DROP; }
static HRESULT STDMETHODCALLTYPE s_looks(IDropSource *t, DWORD e) { (void)t; (void)e; return DRAGDROP_S_USEDEFAULTCURSORS; }
static IDropSourceVtbl s_table = { s_query, s_ref, s_ref, s_go_on, s_looks };
static IDropSource g_source = { &s_table };

// Hands the drag over to Windows, so the files can be let go in any program. Comes back when the
// button is up. Other programs may copy or link, never move, so nothing leaves its folder this way.
int32_t vein_drag_out(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n);
    if (!w) return 0;
    LPITEMIDLIST *ids = NULL;
    UINT count = 0, room = 1;
    for (wchar_t *c = w; *c; c++) room += *c == L'\n';
    ids = calloc(room, sizeof *ids);
    for (wchar_t *at = w, *end; ids && at && *at; at = end) {
        end = wcschr(at, L'\n');
        if (end) *end++ = 0;
        LPITEMIDLIST i = ILCreateFromPathW(at);
        if (i) ids[count++] = i;
    }
    // What is dragged was picked in one folder, so that folder can describe all of it.
    IShellFolder *home = NULL;
    IDataObject *o = NULL;
    DWORD did = 0;
    LPCITEMIDLIST *names = calloc(room, sizeof *names);
    for (UINT i = 0; names && i < count; i++) names[i] = ILFindLastID(ids[i]);
    if (names && count && SUCCEEDED(SHBindToParent(ids[0], &IID_IShellFolder, (void **)&home, NULL))) {
        if (SUCCEEDED(IShellFolder_GetUIObjectOf(home, g_main, count, names, &IID_IDataObject, NULL, (void **)&o))) {
            g_own = true;
            SHDoDragDrop(g_main, o, &g_source, DROPEFFECT_COPY | DROPEFFECT_LINK, &did);
            g_own = false;
            IDataObject_Release(o);
        }
        IShellFolder_Release(home);
    }
    free(names);
    for (UINT i = 0; i < count; i++) ILFree(ids[i]);
    free(ids); free(w);
    // Windows kept the button's release to itself; Vein's window still waits for it.
    PostMessageW(g_main, WM_LBUTTONUP, 0, MAKELPARAM(0xffff, 0xffff));
    return did != 0;
}

// ---- out of the Recycle Bin

// Where a thing in the bin came from, and when. Beside every "$R..." Windows keeps an "$I..." with both.
// ---- the Recycle Bin

static bool on_wine(void) { return GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "wine_get_version") != NULL; }

// A letter made with subst is a folder of another drive, and only that drive has a bin.
static wchar_t *true_path(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n);
    for (int turn = 0; w && turn < 4 && w[0] && w[1] == L':'; turn++) {
        wchar_t drive[3] = { w[0], L':', 0 }, to[1024];
        if (!QueryDosDeviceW(drive, to, 1024) || wcsncmp(to, L"\\??\\", 4) || to[4] == 0 || to[5] != L':') break;
        size_t base = wcslen(to + 4);
        if (base && to[4 + base - 1] == L'\\') base--;
        wchar_t *at = calloc(base + wcslen(w) + 2, sizeof *at);
        if (!at) break;
        wmemcpy(at, to + 4, base); wcscpy(at + base, w + 2);
        free(w); w = at;
    }
    return w;
}

// Watches one deletion and stops it when Windows would erase the file instead of keeping it.
typedef struct { IFileOperationProgressSink iface; bool erases, failed, went; } Watch;
static HRESULT STDMETHODCALLTYPE w_query(IFileOperationProgressSink *s, REFIID id, void **out) {
    if (IsEqualGUID(id, &IID_IUnknown) || IsEqualGUID(id, &IID_IFileOperationProgressSink)) { *out = s; return S_OK; }
    *out = NULL; return E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE w_ref(IFileOperationProgressSink *s) { (void)s; return 1; } // lives on the stack
static HRESULT STDMETHODCALLTYPE w_start(IFileOperationProgressSink *s) { (void)s; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_finish(IFileOperationProgressSink *s, HRESULT r) { (void)s; (void)r; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_prename(IFileOperationProgressSink *s, DWORD f, IShellItem *i, LPCWSTR n) { (void)s; (void)f; (void)i; (void)n; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_rename(IFileOperationProgressSink *s, DWORD f, IShellItem *i, LPCWSTR n, HRESULT r, IShellItem *o) { (void)s; (void)f; (void)i; (void)n; (void)r; (void)o; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_pmove(IFileOperationProgressSink *s, DWORD f, IShellItem *i, IShellItem *d, LPCWSTR n) { (void)s; (void)f; (void)i; (void)d; (void)n; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_move(IFileOperationProgressSink *s, DWORD f, IShellItem *i, IShellItem *d, LPCWSTR n, HRESULT r, IShellItem *o) { (void)s; (void)f; (void)i; (void)d; (void)n; (void)r; (void)o; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_pdelete(IFileOperationProgressSink *s, DWORD f, IShellItem *i) {
    (void)i;
    if (f & TSF_DELETE_RECYCLE_IF_POSSIBLE) return S_OK;
    ((Watch *)s)->erases = true;
    return E_ABORT;
}
static HRESULT STDMETHODCALLTYPE w_delete(IFileOperationProgressSink *s, DWORD f, IShellItem *i, HRESULT r, IShellItem *o) {
    (void)f; (void)i; (void)o;
    if (FAILED(r)) ((Watch *)s)->failed = true; else ((Watch *)s)->went = true;
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE w_pnew(IFileOperationProgressSink *s, DWORD f, IShellItem *d, LPCWSTR n) { (void)s; (void)f; (void)d; (void)n; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_new(IFileOperationProgressSink *s, DWORD f, IShellItem *d, LPCWSTR n, LPCWSTR t, DWORD a, HRESULT r, IShellItem *o) { (void)s; (void)f; (void)d; (void)n; (void)t; (void)a; (void)r; (void)o; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_update(IFileOperationProgressSink *s, UINT a, UINT b) { (void)s; (void)a; (void)b; return S_OK; }
static HRESULT STDMETHODCALLTYPE w_timer(IFileOperationProgressSink *s) { (void)s; return S_OK; }
static IFileOperationProgressSinkVtbl g_watch = {
    .QueryInterface = w_query, .AddRef = w_ref, .Release = w_ref, .StartOperations = w_start, .FinishOperations = w_finish,
    .PreRenameItem = w_prename, .PostRenameItem = w_rename, .PreMoveItem = w_pmove, .PostMoveItem = w_move, .PreCopyItem = w_pmove, .PostCopyItem = w_move,
    .PreDeleteItem = w_pdelete, .PostDeleteItem = w_delete, .PreNewItem = w_pnew, .PostNewItem = w_new,
    .UpdateProgress = w_update, .ResetTimer = w_timer, .PauseTimer = w_timer, .ResumeTimer = w_timer };

// 1 it is in the bin, 2 this place has no bin and the file is untouched, 0 it could not be done.
int32_t vein_trash(const uint8_t *p, size_t n, uint8_t *out, size_t cap, uint64_t *len) {
    (void)out; (void)cap; *len = 0; // Windows does not say where it put it; vein_untrash looks for it
    wchar_t *w = true_path(p, n);
    if (!w || !w[0]) { free(w); return 0; }
    int32_t done = 0;
    if (on_wine()) {
        // Wine has no IFileOperation to speak of. Its bin is for fixed disks alone, as far as this test bed goes.
        wchar_t root[4] = { w[0], L':', L'\\', 0 }; UINT kind = GetDriveTypeW(root);
        SHFILEOPSTRUCTW op = { .hwnd = g_main, .wFunc = FO_DELETE, .pFrom = w, .fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT };
        done = kind == DRIVE_REMOVABLE || kind == DRIVE_REMOTE ? 2 : SHFileOperationW(&op) == 0 && !op.fAnyOperationsAborted;
        free(w);
        return done;
    }
    Watch watch = { .iface = { &g_watch } };
    IFileOperation *op = NULL; IShellItem *item = NULL;
    if (SUCCEEDED(CoCreateInstance(&CLSID_FileOperation, NULL, CLSCTX_ALL, &IID_IFileOperation, (void **)&op))
        && SUCCEEDED(IFileOperation_SetOperationFlags(op, FOF_ALLOWUNDO | FOF_NO_UI | FOFX_EARLYFAILURE | FOFX_RECYCLEONDELETE | FOFX_SHOWELEVATIONPROMPT))
        && SUCCEEDED(IFileOperation_SetOwnerWindow(op, g_main))
        && SUCCEEDED(SHCreateItemFromParsingName(w, NULL, &IID_IShellItem, (void **)&item))
        && SUCCEEDED(IFileOperation_DeleteItem(op, item, &watch.iface))) {
        HRESULT r = IFileOperation_PerformOperations(op); BOOL cut = FALSE;
        IFileOperation_GetAnyOperationsAborted(op, &cut);
        if (watch.erases) done = 2;
        else done = SUCCEEDED(r) && !cut && watch.went && !watch.failed && GetFileAttributesW(w) == INVALID_FILE_ATTRIBUTES;
    }
    if (item) IShellItem_Release(item);
    if (op) IFileOperation_Release(op);
    free(w);
    return done;
}

static bool came_from(IShellFolder2 *bin, LPCITEMIDLIST id, wchar_t *from, size_t cap, uint64_t *when) {
    STRRET r; wchar_t at[1024] = L""; from[0] = 0; *when = 0;
    if (FAILED(IShellFolder2_GetDisplayNameOf(bin, id, SHGDN_FORPARSING, &r)) || FAILED(StrRetToBufW(&r, id, at, 1024))) return false;
    wchar_t *leaf = wcsrchr(at, L'\\');
    if (leaf && !_wcsnicmp(leaf + 1, L"$R", 2)) {
        leaf[2] = L'I';
        HANDLE h = CreateFileW(at, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL);
        if (h == INVALID_HANDLE_VALUE) return false;
        static uint8_t b[66000]; DWORD n = 0; uint64_t version = 0;
        BOOL ok = ReadFile(h, b, sizeof b, &n, NULL); CloseHandle(h);
        if (!ok || n < 28) return false;
        memcpy(&version, b, 8); memcpy(when, b + 16, 8);
        size_t head = version == 1 ? 24 : 28, chars = (n - head) / 2;
        if (chars == 0 || chars >= cap) return false;
        memcpy(from, b + head, chars * 2); from[chars] = 0;
        return from[0] != 0;
    }
    // Any other bin is asked in the shell's own words: the folder, and the name.
    static const SHCOLUMNID FOLDER = { { 0x9b174b33, 0x40ff, 0x11d2, { 0xa2, 0x7e, 0x00, 0xc0, 0x4f, 0xc3, 0x08, 0x71 } }, 2 };
    VARIANT v; VariantInit(&v);
    wchar_t name[600] = L"";
    if (FAILED(IShellFolder2_GetDisplayNameOf(bin, id, SHGDN_INFOLDER, &r)) || FAILED(StrRetToBufW(&r, id, name, 600))) return false;
    if (SUCCEEDED(IShellFolder2_GetDetailsEx(bin, id, &FOLDER, &v)) && v.vt == VT_BSTR) _snwprintf(from, cap - 1, L"%ls\\%ls", v.bstrVal, name);
    else {
        SHELLDETAILS d;
        if (SUCCEEDED(IShellFolder2_GetDetailsOf(bin, id, 1, &d)) && SUCCEEDED(StrRetToBufW(&d.str, id, at, 1024))) _snwprintf(from, cap - 1, L"%ls\\%ls", at, name);
    }
    VariantClear(&v);
    from[cap - 1] = 0;
    return from[0] != 0;
}

// Puts back what was last thrown away from this path. The caller has seen that the name is free.
int32_t vein_untrash(const uint8_t *p, size_t n) {
    wchar_t *want = true_path(p, n);
    LPITEMIDLIST place = NULL, best = NULL, id;
    IShellFolder *desk = NULL; IShellFolder2 *bin = NULL; IEnumIDList *all = NULL; IContextMenu *menu = NULL;
    uint64_t newest = 0; int32_t ok = 0;
    if (want && SUCCEEDED(SHGetSpecialFolderLocation(g_main, CSIDL_BITBUCKET, &place)) && SUCCEEDED(SHGetDesktopFolder(&desk))
        && SUCCEEDED(IShellFolder_BindToObject(desk, place, NULL, &IID_IShellFolder2, (void **)&bin))
        && IShellFolder2_EnumObjects(bin, g_main, SHCONTF_FOLDERS | SHCONTF_NONFOLDERS | SHCONTF_INCLUDEHIDDEN, &all) == S_OK) {
        while (IEnumIDList_Next(all, 1, &id, NULL) == S_OK) {
            wchar_t from[2048]; uint64_t when;
            if (came_from(bin, id, from, 2048, &when) && !_wcsicmp(from, want) && (!best || when >= newest)) { ILFree(best); best = id; newest = when; }
            else ILFree(id);
        }
        if (best && SUCCEEDED(IShellFolder2_GetUIObjectOf(bin, g_main, 1, (LPCITEMIDLIST *)&best, &IID_IContextMenu, NULL, (void **)&menu))) {
            HMENU h = CreatePopupMenu();
            if (h && SUCCEEDED(IContextMenu_QueryContextMenu(menu, h, 0, 1, 0x7fff, CMF_NORMAL))) {
                // Wine knows its Restore, the first item, only by number.
                bool wine = on_wine();
                LPCSTR verb = wine ? MAKEINTRESOURCEA(GetMenuItemID(h, 0) - 1) : "undelete";
                CMINVOKECOMMANDINFO c = { .cbSize = sizeof c, .fMask = CMIC_MASK_FLAG_NO_UI, .hwnd = g_main, .lpVerb = verb, .nShow = SW_SHOWNORMAL };
                ok = SUCCEEDED(IContextMenu_InvokeCommand(menu, &c));
            }
            if (h) DestroyMenu(h);
        }
    }
    // The shell may still be at it for a moment.
    for (int i = 0; ok && i < 100 && GetFileAttributesW(want) == INVALID_FILE_ATTRIBUTES; i++) Sleep(20);
    ok = ok && GetFileAttributesW(want) != INVALID_FILE_ATTRIBUTES;
    if (menu) IContextMenu_Release(menu);
    if (all) IEnumIDList_Release(all);
    if (bin) IShellFolder2_Release(bin);
    if (desk) IShellFolder_Release(desk);
    ILFree(best); ILFree(place); free(want);
    return ok;
}

// ---- opening folders in Vein

static const wchar_t *const VERBS[] = { L"Software\\Classes\\Directory\\shell", L"Software\\Classes\\Drive\\shell" };
#define WIN_E L"Software\\Classes\\CLSID\\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}"

static bool read_text(const wchar_t *key, const wchar_t *name, wchar_t *out, DWORD chars) { DWORD n = chars * 2; out[0] = 0; return RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_SZ, NULL, out, &n) == ERROR_SUCCESS; }
static bool write_text(const wchar_t *key, const wchar_t *name, const wchar_t *v) { return RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ, v, (DWORD)(wcslen(v) + 1) * 2) == ERROR_SUCCESS; }
static bool in_use(void) { wchar_t v[64]; return read_text(VERBS[0], NULL, v, 64) && wcscmp(v, L"vein") == 0; }

// Whether Win+E leads to Vein, or to nothing yet; another program's entry there is left alone.
static bool keys_ours(void) {
    wchar_t v[1100], key[200], line[1100];
    if (!read_text(WIN_E L"\\shell\\opennewwindow\\command", NULL, v, 1100)) return true;
    swprintf(key, 200, L"%ls\\vein\\command", VERBS[0]);
    return read_text(key, NULL, line, 1100) && _wcsnicmp(line, v, wcslen(v)) == 0;
}

static bool take_folders(void) {
    bool keys = keys_ours();
    wchar_t me[1024], line[1100], key[200], old[300];
    GetModuleFileNameW(NULL, me, 1024);
    bool ok = true;
    for (int i = 0; i < 2; i++) {
        swprintf(key, 200, L"%ls\\vein", VERBS[i]);
        ok = write_text(key, NULL, L"Open in Vein") && ok;
        swprintf(key, 200, L"%ls\\vein\\command", VERBS[i]);
        swprintf(line, 1100, L"\"%ls\" \"%%1\"", me);
        ok = write_text(key, NULL, line) && ok;
        // What was there is kept beside it, for the way back.
        if (read_text(VERBS[i], NULL, old, 300) && wcscmp(old, L"vein") != 0) ok = write_text(VERBS[i], L"VeinBefore", old) && ok;
        if (ok) ok = write_text(VERBS[i], NULL, L"vein");
    }
    swprintf(line, 1100, L"\"%ls\"", me);
    if (ok && keys) ok = write_text(WIN_E L"\\shell\\opennewwindow\\command", NULL, line) && write_text(WIN_E L"\\shell\\opennewwindow\\command", L"DelegateExecute", L"");
    return ok;
}
static void leave_folders(void) {
    wchar_t v[1100], key[200];
    if (keys_ours() && read_text(WIN_E L"\\shell\\opennewwindow\\command", NULL, v, 1100)) {
        RegDeleteTreeW(HKEY_CURRENT_USER, WIN_E L"\\shell\\opennewwindow");
        RegDeleteKeyW(HKEY_CURRENT_USER, WIN_E L"\\shell");
        RegDeleteKeyW(HKEY_CURRENT_USER, WIN_E);
    }
    for (int i = 0; i < 2; i++) {
        if (read_text(VERBS[i], NULL, v, 1100) && wcscmp(v, L"vein") == 0) {
            if (read_text(VERBS[i], L"VeinBefore", v, 1100)) write_text(VERBS[i], NULL, v);
            else RegDeleteKeyValueW(HKEY_CURRENT_USER, VERBS[i], NULL);
        }
        RegDeleteKeyValueW(HKEY_CURRENT_USER, VERBS[i], L"VeinBefore");
        swprintf(key, 200, L"%ls\\vein", VERBS[i]);
        RegDeleteTreeW(HKEY_CURRENT_USER, key);
    }
}

// 0 asks, 1 turns it on, 2 turns it off. Answers whether folders open in Vein now.
int32_t vein_folders(uint32_t what) {
    if (what == 1 && !take_folders()) leave_folders();
    if (what == 2) leave_folders();
    if (what) SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, NULL, NULL);
    if (!what && in_use()) {
        // Vein was moved: a folder must never lead to a program that is no longer there.
        wchar_t line[1100], key[200];
        swprintf(key, 200, L"%ls\\vein\\command", VERBS[0]);
        if (read_text(key, NULL, line, 1100)) { PathRemoveArgsW(line); PathUnquoteSpacesW(line); if (GetFileAttributesW(line) == INVALID_FILE_ATTRIBUTES) take_folders(); }
    }
    return in_use();
}

uint64_t vein_tags_get(const uint8_t *p, size_t n, uint8_t *out, size_t cap) { (void)p; (void)n; (void)out; (void)cap; return 0; }
int32_t vein_tags_put(const uint8_t *p, size_t n, const uint8_t *t, size_t m) { (void)p; (void)n; (void)t; (void)m; return 0; }
int32_t vein_airdrop(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
uint64_t vein_info(const uint8_t *p, size_t n, uint8_t *out, size_t cap) { (void)p; (void)n; (void)out; (void)cap; return 0; } // Windows shows its own Properties

// ---- what was opened lately: the shortcuts Windows keeps for its own Recent list

static wchar_t *g_recent; static volatile LONG g_looking;
typedef struct { uint64_t when; wchar_t name[MAX_PATH]; } Late;
static int late_first(const void *a, const void *b) { const Late *x = a, *y = b; return x->when < y->when ? 1 : x->when > y->when ? -1 : 0; }
static unsigned __stdcall look_back(void *arg) {
    (void)arg;
    enum { MOST = 400, KEEP = 80 };
    wchar_t dir[MAX_PATH], at[MAX_PATH * 2]; WIN32_FIND_DATAW d; size_t n = 0, len = 0;
    Late *all = calloc(MOST, sizeof *all); wchar_t *out = calloc(KEEP * 1100, sizeof *out);
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (all && out && SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_RECENT, NULL, 0, dir))) {
        _snwprintf(at, MAX_PATH * 2, L"%ls\\*.lnk", dir);
        HANDLE h = FindFirstFileW(at, &d);
        if (h != INVALID_HANDLE_VALUE) {
            do { all[n].when = (uint64_t)d.ftLastWriteTime.dwHighDateTime << 32 | d.ftLastWriteTime.dwLowDateTime; wcscpy(all[n++].name, d.cFileName); } while (n < MOST && FindNextFileW(h, &d));
            FindClose(h);
        }
        qsort(all, n, sizeof *all, late_first);
        for (size_t i = 0; i < n && i < KEEP; i++) {
            IShellLinkW *l = NULL; IPersistFile *f = NULL; wchar_t to[1024] = L"";
            _snwprintf(at, MAX_PATH * 2, L"%ls\\%ls", dir, all[i].name);
            if (SUCCEEDED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&l)) && SUCCEEDED(IShellLinkW_QueryInterface(l, &IID_IPersistFile, (void **)&f))
                && SUCCEEDED(IPersistFile_Load(f, at, STGM_READ)) && IShellLinkW_GetPath(l, to, 1024, NULL, 0) == S_OK && to[0]) {
                size_t k = wcslen(to); memcpy(out + len, to, k * sizeof *to); len += k; out[len++] = L'\n';
            }
            if (f) IPersistFile_Release(f);
            if (l) IShellLinkW_Release(l);
        }
    }
    CoUninitialize();
    free(all); free(g_recent); g_recent = out;
    InterlockedExchange(&g_looking, 0);
    return 0;
}
void vein_recents_ask(void) {
    if (InterlockedCompareExchange(&g_looking, 1, 0)) return;
    uintptr_t h = _beginthreadex(NULL, 0, look_back, NULL, 0, NULL);
    if (h) CloseHandle((HANDLE)h); else InterlockedExchange(&g_looking, 0);
}
int32_t vein_recents(uint8_t *out, size_t cap, uint64_t *len) { *len = 0; if (g_looking) return 1; if (g_recent && g_recent[0]) *len = narrow(g_recent, out, cap); return 0; }

// ---- other programs for a file, this one left out

static bool is_self(const wchar_t *exe) {
    wchar_t me[1000];
    DWORD k = GetModuleFileNameW(NULL, me, 1000);
    return k && k < 1000 && exe && !_wcsicmp(PathFindFileNameW(me), PathFindFileNameW(exe));
}
static size_t opener_line(uint8_t *out, size_t cap, size_t at, const wchar_t *id, const wchar_t *name, const wchar_t *icon) {
    wchar_t line[2400];
    if (wcspbrk(id, L"\t\n") || wcspbrk(name, L"\t\n") || wcslen(id) + wcslen(name) + wcslen(icon) > 2300) return at;
    swprintf(line, 2400, L"%ls\t%ls\t%ls\n", id, name, icon);
    return at + narrow(line, out + at, cap - at);
}
// Store programs are named by an id instead of a file; the shell keeps their pictures in a folder of its own.
static void opener_icon(const wchar_t *id, wchar_t *icon) { swprintf(icon, 1100, wcschr(id, L'\\') && wcschr(id, L':') ? L"%.1000ls" : L"shell:AppsFolder\\%.1000ls", id); }

static bool opener_named(IAssocHandler *h, wchar_t *id, wchar_t *name) {
    LPWSTR a = NULL, b = NULL;
    bool ok = SUCCEEDED(IAssocHandler_GetName(h, &a)) && a && SUCCEEDED(IAssocHandler_GetUIName(h, &b)) && b && wcslen(a) < 1000 && wcslen(b) < 200;
    if (ok) { wcscpy(id, a); wcscpy(name, b); }
    CoTaskMemFree(a); CoTaskMemFree(b);
    return ok && !is_self(id);
}

uint64_t vein_openers(const uint8_t *p, size_t n, uint8_t *out, size_t cap) {
    wchar_t *w = wide(p, n), exe[1000] = L"", main[200] = L"", id[1000], name[200], icon[1100];
    const wchar_t *ext = PathFindExtensionW(w);
    DWORD a = 1000, b = 200;
    size_t at = 0;
    IEnumAssocHandlers *all = NULL; IAssocHandler *h;
    if (!*ext) { free(w); return 0; }
    if (FAILED(AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, ext, L"open", exe, &a))) exe[0] = 0;
    if (FAILED(AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_FRIENDLYAPPNAME, ext, L"open", main, &b))) main[0] = 0;
    // "*" is whatever Windows itself would open it with. Its own "pick a program" window counts as nothing.
    if (main[0] && !is_self(exe) && _wcsicmp(PathFindFileNameW(exe), L"OpenWith.exe")) {
        wcscpy(icon, exe);
        if (SUCCEEDED(SHAssocEnumHandlers(ext, ASSOC_FILTER_NONE, &all)) && all) {
            while (IEnumAssocHandlers_Next(all, 1, &h, NULL) == S_OK) { if (opener_named(h, id, name) && !_wcsicmp(name, main)) opener_icon(id, icon); IAssocHandler_Release(h); }
            IEnumAssocHandlers_Release(all); all = NULL;
        }
        at = opener_line(out, cap, at, L"*", main, icon);
    } else main[0] = 0;
    if (SUCCEEDED(SHAssocEnumHandlers(ext, ASSOC_FILTER_RECOMMENDED, &all)) && all) {
        for (int i = 0; i < 24 && IEnumAssocHandlers_Next(all, 1, &h, NULL) == S_OK; i++) {
            if (opener_named(h, id, name) && _wcsicmp(name, main)) { opener_icon(id, icon); at = opener_line(out, cap, at, id, name, icon); }
            IAssocHandler_Release(h);
        }
        IEnumAssocHandlers_Release(all);
    }
    free(w);
    return at;
}

int32_t vein_open(const uint8_t *p, size_t n);
int32_t vein_open_in(const uint8_t *p, size_t n, const uint8_t *app, size_t m) {
    if (m == 1 && app[0] == '*') return vein_open(p, n);
    wchar_t *w = wide(p, n), *want = wide(app, m), id[1000], name[200];
    IEnumAssocHandlers *all = NULL; IAssocHandler *h; IShellItem *item = NULL; IDataObject *data = NULL;
    int32_t ok = 0;
    if (SUCCEEDED(SHCreateItemFromParsingName(w, NULL, &IID_IShellItem, (void **)&item)) && SUCCEEDED(IShellItem_BindToHandler(item, NULL, &BHID_DataObject, &IID_IDataObject, (void **)&data))
        && SUCCEEDED(SHAssocEnumHandlers(PathFindExtensionW(w), ASSOC_FILTER_NONE, &all)) && all) {
        while (!ok && IEnumAssocHandlers_Next(all, 1, &h, NULL) == S_OK) {
            if (opener_named(h, id, name) && !_wcsicmp(id, want)) ok = SUCCEEDED(IAssocHandler_Invoke(h, data));
            IAssocHandler_Release(h);
        }
        IEnumAssocHandlers_Release(all);
    }
    if (data) IDataObject_Release(data);
    if (item) IShellItem_Release(item);
    free(w); free(want);
    return ok;
}

// Windows' own list, which also opens the file.
void vein_opener_ask(const uint8_t *p, size_t n) {
    wchar_t *w = wide(p, n);
    OPENASINFO o = { .pcszFile = w, .oaifInFlags = OAIF_EXEC | OAIF_HIDE_REGISTRATION };
    SHOpenWithDialog(g_main, &o);
    free(w);
}
uint64_t vein_opener_asked(uint8_t *out, size_t cap) { (void)out; (void)cap; return 0; }
