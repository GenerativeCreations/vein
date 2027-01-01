// The browser half of Vein: Chromium, in a process of its own.
//
// Chromium's own launcher (bootstrap.exe, renamed VeinWeb.exe) loads this library, so its sandbox is
// always on. Vein starts it, sends one command a line on standard input, and reads one event a line
// from standard output. When Vein goes, the input ends and so does this.
//
//   in   o ID WINDOW W H URL   s ID W H SHOWN   g ID URL   b|f|r|x|c|i ID   z ID +|-|0   d ID JSON   h ID PATH|PATH (files for the page, or none)
//   out  R   n ID LOADING BACK FORWARD   u ID URL   t ID TITLE   w ID URL   a ID REQ OK JSON
//        k ID KEY MODS   i ID   l ID PATH   q ID   p ID HOW KINDS (it wants 0 a file, 1 files, 2 a folder)
#include <windows.h>
#include <shlobj.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "include/cef_api_hash.h"
#include "include/cef_sandbox_win.h"
#include "include/capi/cef_app_capi.h"
#include "include/capi/cef_browser_capi.h"
#include "include/capi/cef_client_capi.h"
#include "include/capi/cef_devtools_message_observer_capi.h"
#include "include/capi/cef_dialog_handler_capi.h"
#include "include/capi/cef_task_capi.h"

enum { MAX_PAGES = 64 };
typedef struct { uint64_t id; HWND host; cef_browser_t *b; cef_registration_t *watch; int w, h; bool shown, closing, editor; char *first; cef_file_dialog_callback_t *files; } Page;
static Page g_page[MAX_PAGES];
static CRITICAL_SECTION g_say;
static HANDLE g_out, g_in;
static bool g_ready, g_leaving;

// Everything below is one of a kind and lives as long as the process, so counting is not needed.
static void CEF_CALLBACK keep(cef_base_ref_counted_t *b) { (void)b; }
static int CEF_CALLBACK let(cef_base_ref_counted_t *b) { (void)b; return 0; }
static int CEF_CALLBACK one(cef_base_ref_counted_t *b) { (void)b; return 0; }
static int CEF_CALLBACK some(cef_base_ref_counted_t *b) { (void)b; return 1; }
static void base(void *p, size_t n) { cef_base_ref_counted_t *b = p; b->size = n; b->add_ref = keep; b->release = let; b->has_one_ref = one; b->has_at_least_one_ref = some; }
#define FREE(p) do { if (p) (p)->base.release(&(p)->base); } while (0)

// ---- words

static void say(const char *head, const char *text, size_t n) {
    // Line breaks inside a title would start a new line of ours.
    char *line = malloc(strlen(head) + n + 2);
    if (!line) return;
    size_t at = strlen(head);
    memcpy(line, head, at);
    for (size_t i = 0; i < n; i++) line[at++] = text[i] == '\n' || text[i] == '\r' ? ' ' : text[i];
    line[at++] = '\n';
    EnterCriticalSection(&g_say);
    for (size_t sent = 0; sent < at;) { DWORD k = 0; if (!WriteFile(g_out, line + sent, (DWORD)(at - sent), &k, NULL) || !k) break; sent += k; }
    LeaveCriticalSection(&g_say);
    free(line);
}
static void say_text(char what, uint64_t id, const cef_string_t *s) {
    cef_string_utf8_t u = { 0 };
    char head[40];
    snprintf(head, sizeof head, "%c %llu ", what, (unsigned long long)id);
    if (s && s->length) cef_string_utf16_to_utf8(s->str, s->length, &u);
    say(head, u.str ? u.str : "", u.length);
    cef_string_utf8_clear(&u);
}
static cef_string_t text(const char *s) { cef_string_t t = { 0 }; cef_string_utf8_to_utf16(s, strlen(s), &t); return t; }

static Page *by_id(uint64_t id) { for (int i = 0; i < MAX_PAGES; i++) if (g_page[i].id == id && id) return &g_page[i]; return NULL; }
static Page *by_browser(cef_browser_t *b) {
    int n = b->get_identifier(b);
    for (int i = 0; i < MAX_PAGES; i++) if (g_page[i].b && g_page[i].b->get_identifier(g_page[i].b) == n) return &g_page[i];
    return NULL;
}

// ---- what Chromium tells us

static void CEF_CALLBACK on_state(cef_load_handler_t *h, cef_browser_t *b, int loading, int back, int forward) {
    (void)h; Page *p = by_browser(b); FREE(b);
    char s[64]; if (p) { snprintf(s, sizeof s, "n %llu %d %d %d", (unsigned long long)p->id, loading, back, forward); say(s, "", 0); }
}
static void CEF_CALLBACK on_start(cef_load_handler_t *h, cef_browser_t *b, cef_frame_t *f, cef_transition_type_t t) { (void)h; (void)t; FREE(b); FREE(f); }
static void CEF_CALLBACK on_end(cef_load_handler_t *h, cef_browser_t *b, cef_frame_t *f, int code) { (void)h; (void)code; FREE(b); FREE(f); }
static cef_load_handler_t g_load;

static void CEF_CALLBACK on_address(cef_display_handler_t *h, cef_browser_t *b, cef_frame_t *f, const cef_string_t *url) {
    (void)h; Page *p = by_browser(b);
    if (p && f->is_main(f)) say_text('u', p->id, url);
    FREE(b); FREE(f);
}
static void CEF_CALLBACK on_title(cef_display_handler_t *h, cef_browser_t *b, const cef_string_t *t) { (void)h; Page *p = by_browser(b); if (p) say_text('t', p->id, t); FREE(b); }
static cef_display_handler_t g_display;

// Links meant for a new tab become a tab of Vein. Real pop-up windows, which sign-in pages talk to, stay.
static int CEF_CALLBACK on_popup(cef_life_span_handler_t *h, cef_browser_t *b, cef_frame_t *f, int popup, const cef_string_t *url, const cef_string_t *name,
    cef_window_open_disposition_t how, int gesture, const cef_popup_features_t *features, cef_window_info_t *info, cef_client_t **client, cef_browser_settings_t *settings, cef_dictionary_value_t **extra, int *no_js) {
    (void)h; (void)popup; (void)name; (void)features; (void)info; (void)client; (void)settings; (void)extra; (void)no_js;
    Page *p = by_browser(b);
    int stop = 1;
    if (gesture && how == CEF_WOD_NEW_POPUP) stop = 0;
    else if (gesture && p) say_text('w', p->id, url);
    FREE(b); FREE(f);
    return stop;
}
// Pages report in while they are still being made, so the first report must already find its page.
static Page *g_opening;
static void CEF_CALLBACK on_made(cef_life_span_handler_t *h, cef_browser_t *b) { (void)h; if (g_opening && !g_opening->b) g_opening->b = b; else FREE(b); }
static int CEF_CALLBACK do_close(cef_life_span_handler_t *h, cef_browser_t *b) { (void)h; FREE(b); return 0; }
static void CEF_CALLBACK on_gone(cef_life_span_handler_t *h, cef_browser_t *b) {
    (void)h;
    Page *p = by_browser(b);
    FREE(b);
    if (p) {
        FREE(p->watch);
        FREE(p->files);
        cef_browser_t *own = p->b;
        free(p->first);
        memset(p, 0, sizeof *p);
        FREE(own);
    }
    if (g_leaving) { for (int i = 0; i < MAX_PAGES; i++) if (g_page[i].b) return; cef_quit_message_loop(); }
}
static cef_life_span_handler_t g_life;

static int CEF_CALLBACK from_tab(cef_request_handler_t *h, cef_browser_t *b, cef_frame_t *f, const cef_string_t *url, cef_window_open_disposition_t how, int gesture) {
    (void)h; (void)how; Page *p = by_browser(b);
    if (p && gesture) say_text('w', p->id, url);
    FREE(b); FREE(f);
    return 1;
}
static void CEF_CALLBACK on_crash(cef_request_handler_t *h, cef_browser_t *b, cef_termination_status_t s, int code, const cef_string_t *why) {
    (void)h; (void)s; (void)code; (void)why; Page *p = by_browser(b); FREE(b);
    char t[40]; if (p) { snprintf(t, sizeof t, "q %llu", (unsigned long long)p->id); say(t, "", 0); }
}
static cef_request_handler_t g_request;

// The keys Vein keeps for itself while a page has the keyboard.
static int CEF_CALLBACK on_key(cef_keyboard_handler_t *h, cef_browser_t *b, const cef_key_event_t *e, cef_event_handle_t os, int *shortcut) {
    (void)h; (void)os; (void)shortcut;
    Page *p = by_browser(b); FREE(b);
    if (!p || (e->type != KEYEVENT_RAWKEYDOWN && e->type != KEYEVENT_KEYDOWN)) return 0;
    bool c = e->modifiers & EVENTFLAG_CONTROL_DOWN, s = e->modifiers & EVENTFLAG_SHIFT_DOWN, a = e->modifiers & EVENTFLAG_ALT_DOWN;
    int k = e->windows_key_code;
    // In the editor most of them belong to the document: bold, italic, align, zoom.
    if (p->editor && c && !a && k != 'T' && k != 'W' && k != VK_TAB && k != VK_OEM_5 && !(s && k && strchr("EHD ", k))) return 0;
    bool ours = (c && !a && !s && strchr("LTWDRBI", k) && k) || (c && !a && s && k && strchr("EHD ", k)) || (c && !a && (k == VK_TAB || k == VK_OEM_5 || k == VK_OEM_PLUS || k == VK_OEM_MINUS || k == '0'))
        || (a && !c && (k == VK_LEFT || k == VK_RIGHT)) || (!c && !a && (k == VK_F5 || k == VK_F6));
    if (!ours) return 0;
    char t[64]; snprintf(t, sizeof t, "k %llu %d %d", (unsigned long long)p->id, k, c | s << 1 | a << 2);
    say(t, "", 0);
    return 1;
}
static cef_keyboard_handler_t g_keys;

static void CEF_CALLBACK on_lost(cef_focus_handler_t *h, cef_browser_t *b, int next) { (void)h; (void)next; FREE(b); }
// A page that finishes loading does not pull the keyboard away from what the person is typing.
static int CEF_CALLBACK on_want(cef_focus_handler_t *h, cef_browser_t *b, cef_focus_source_t why) { (void)h; FREE(b); return why == FOCUS_SOURCE_NAVIGATION; }
static void CEF_CALLBACK on_got(cef_focus_handler_t *h, cef_browser_t *b) {
    (void)h; Page *p = by_browser(b); FREE(b);
    char t[40]; if (p) { snprintf(t, sizeof t, "i %llu", (unsigned long long)p->id); say(t, "", 0); }
}
static cef_focus_handler_t g_focus;

// Downloads go to the Downloads folder under a free name, like in any browser.
static int CEF_CALLBACK may_load(cef_download_handler_t *h, cef_browser_t *b, const cef_string_t *u, const cef_string_t *m) { (void)h; (void)u; (void)m; FREE(b); return 1; }
static int CEF_CALLBACK on_download(cef_download_handler_t *h, cef_browser_t *b, cef_download_item_t *d, const cef_string_t *name, cef_before_download_callback_t *go) {
    (void)h;
    PWSTR dir = NULL;
    wchar_t leaf[200] = L"download", to[1200];
    if (name && name->length) { size_t n = name->length < 199 ? name->length : 199; memcpy(leaf, name->str, n * 2); leaf[n] = 0; }
    for (wchar_t *c = leaf; *c; c++) if (*c < 32 || wcschr(L"\\/:*?\"<>|", *c)) *c = L'_';
    if (SUCCEEDED(SHGetKnownFolderPath(&FOLDERID_Downloads, 0, NULL, &dir))) {
        wchar_t *dot = wcsrchr(leaf, L'.');
        int stem = dot && dot != leaf ? (int)(dot - leaf) : (int)wcslen(leaf);
        _snwprintf(to, 1200, L"%ls\\%ls", dir, leaf);
        for (int i = 2; GetFileAttributesW(to) != INVALID_FILE_ATTRIBUTES && i < 1000; i++) _snwprintf(to, 1200, L"%ls\\%.*ls (%d)%ls", dir, stem, leaf, i, leaf + stem);
        cef_string_t t = { 0 };
        cef_string_utf16_set((const char16_t *)to, wcslen(to), &t, 1);
        go->cont(go, &t, 0);
        cef_string_utf16_clear(&t);
    }
    CoTaskMemFree(dir);
    FREE(b); FREE(d); FREE(go);
    return 1;
}
static void CEF_CALLBACK on_loaded(cef_download_handler_t *h, cef_browser_t *b, cef_download_item_t *d, cef_download_item_callback_t *c) {
    (void)h; Page *p = by_browser(b);
    if (p && d->is_complete(d)) { cef_string_userfree_t s = d->get_full_path(d); say_text('l', p->id, s); cef_string_userfree_utf16_free(s); }
    FREE(b); FREE(d); FREE(c);
}
static cef_download_handler_t g_down;

// A page wants files. Vein shows its own folder view for that, and `h` brings the answer. Saving keeps
// Windows' own window.
static int CEF_CALLBACK on_files(cef_dialog_handler_t *h, cef_browser_t *b, cef_file_dialog_mode_t mode, const cef_string_t *title, const cef_string_t *start,
    cef_string_list_t kinds, cef_string_list_t ends, cef_string_list_t about, cef_file_dialog_callback_t *go) {
    (void)h; (void)title; (void)start; (void)ends; (void)about;
    Page *p = by_browser(b); FREE(b);
    if (!p || mode == FILE_DIALOG_SAVE) { FREE(go); return 0; }
    if (p->files) { p->files->cancel(p->files); FREE(p->files); }
    p->files = go;
    char head[80];
    snprintf(head, sizeof head, "p %llu %d ", (unsigned long long)p->id, mode == FILE_DIALOG_OPEN_FOLDER ? 2 : mode == FILE_DIALOG_OPEN_MULTIPLE);
    char all[400] = "";
    for (size_t i = 0; kinds && i < cef_string_list_size(kinds); i++) {
        cef_string_t s = { 0 }; cef_string_utf8_t u = { 0 };
        if (cef_string_list_value(kinds, i, &s)) cef_string_utf16_to_utf8(s.str, s.length, &u);
        if (u.str && strlen(all) + u.length + 3 < sizeof all) { if (all[0]) strcat(all, ", "); strcat(all, u.str); }
        cef_string_utf8_clear(&u); cef_string_utf16_clear(&s);
    }
    say(head, all, strlen(all));
    return 1;
}
static cef_dialog_handler_t g_files;
static void give(Page *p, char *q) {
    cef_file_dialog_callback_t *go = p->files;
    if (!go) return;
    p->files = NULL;
    if (*q) {
        cef_string_list_t all = cef_string_list_alloc();
        for (char *end; q; q = end) { end = strchr(q, '|'); if (end) *end++ = 0; if (*q) { cef_string_t s = text(q); cef_string_list_append(all, &s); cef_string_utf16_clear(&s); } }
        go->cont(go, all);
        cef_string_list_free(all);
    } else go->cancel(go);
    FREE(go);
}

// Answers to an agent's questions about the page.
static int CEF_CALLBACK dt_any(cef_dev_tools_message_observer_t *o, cef_browser_t *b, const void *m, size_t n) { (void)o; (void)m; (void)n; FREE(b); return 0; }
static void CEF_CALLBACK dt_answer(cef_dev_tools_message_observer_t *o, cef_browser_t *b, int req, int ok, const void *r, size_t n) {
    (void)o; Page *p = by_browser(b); FREE(b);
    char t[64]; if (p) { snprintf(t, sizeof t, "a %llu %d %d ", (unsigned long long)p->id, req, ok); say(t, r, n); }
}
static void CEF_CALLBACK dt_event(cef_dev_tools_message_observer_t *o, cef_browser_t *b, const cef_string_t *m, const void *r, size_t n) { (void)o; (void)m; (void)r; (void)n; FREE(b); }
static void CEF_CALLBACK dt_on(cef_dev_tools_message_observer_t *o, cef_browser_t *b) { (void)o; FREE(b); }
static cef_dev_tools_message_observer_t g_watch;

static cef_load_handler_t *CEF_CALLBACK get_load(cef_client_t *c) { (void)c; return &g_load; }
static cef_display_handler_t *CEF_CALLBACK get_display(cef_client_t *c) { (void)c; return &g_display; }
static cef_life_span_handler_t *CEF_CALLBACK get_life(cef_client_t *c) { (void)c; return &g_life; }
static cef_request_handler_t *CEF_CALLBACK get_request(cef_client_t *c) { (void)c; return &g_request; }
static cef_keyboard_handler_t *CEF_CALLBACK get_keys(cef_client_t *c) { (void)c; return &g_keys; }
static cef_focus_handler_t *CEF_CALLBACK get_focus(cef_client_t *c) { (void)c; return &g_focus; }
static cef_download_handler_t *CEF_CALLBACK get_down(cef_client_t *c) { (void)c; return &g_down; }
static cef_dialog_handler_t *CEF_CALLBACK get_files(cef_client_t *c) { (void)c; return &g_files; }
static cef_client_t g_client;

// ---- what Vein tells us

static void fit(Page *p) {
    if (!p->b) return;
    cef_browser_host_t *h = p->b->get_host(p->b);
    HWND w = h->get_window_handle(h);
    if (w) SetWindowPos(w, NULL, 0, 0, p->w, p->h, SWP_NOZORDER | SWP_NOACTIVATE | (p->shown ? SWP_SHOWWINDOW : SWP_HIDEWINDOW));
    FREE(h);
}

static void open_page(Page *p, const char *url) {
    cef_window_info_t wi = { .size = sizeof wi };
    wi.style = WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS | WS_TABSTOP | WS_VISIBLE;
    wi.parent_window = p->host;
    wi.bounds = (cef_rect_t){ 0, 0, p->w, p->h };
    wi.runtime_style = CEF_RUNTIME_STYLE_ALLOY;
    cef_browser_settings_t bs = { .size = sizeof bs };
    cef_string_t u = text(url);
    g_opening = p;
    cef_browser_t *b = cef_browser_host_create_browser_sync(&wi, &g_client, &u, &bs, NULL, NULL);
    g_opening = NULL;
    if (p->b) FREE(b); else p->b = b;
    cef_string_utf16_clear(&u);
    if (!p->b) { char t[40]; snprintf(t, sizeof t, "q %llu", (unsigned long long)p->id); say(t, "", 0); memset(p, 0, sizeof *p); return; }
    cef_browser_host_t *h = p->b->get_host(p->b);
    p->watch = h->add_dev_tools_message_observer(h, &g_watch);
    FREE(h);
    fit(p);
}

static void leave(void) {
    g_leaving = true;
    bool any = false;
    for (int i = 0; i < MAX_PAGES; i++) if (g_page[i].b) { any = true; cef_browser_host_t *h = g_page[i].b->get_host(g_page[i].b); h->close_browser(h, 1); FREE(h); }
    if (!any) cef_quit_message_loop();
}

static void obey(char *s) {
    if (!*s) { leave(); return; }
    char what = s[0], *q = s + 1;
    uint64_t id = strtoull(q, &q, 10);
    Page *p = by_id(id);
    if (what == 'o' && !p) {
        for (int i = 0; i < MAX_PAGES && !p; i++) if (!g_page[i].id && !g_page[i].b) p = &g_page[i];
        if (!p) return;
        p->id = id;
        p->host = (HWND)(uintptr_t)strtoull(q, &q, 10);
        p->w = (int)strtol(q, &q, 10); p->h = (int)strtol(q, &q, 10);
        p->shown = true;
        while (*q == ' ') q++;
        p->editor = !strncmp(q, "file:", 5) && strstr(q, "#vein-editor"); // only Vein opens an address with this at its end
        open_page(p, q);
        return;
    }
    if (!p || !p->b) return;
    while (*q == ' ') q++;
    cef_browser_t *b = p->b;
    cef_browser_host_t *h = b->get_host(b);
    if (what == 's') { p->w = (int)strtol(q, &q, 10); p->h = (int)strtol(q, &q, 10); p->shown = strtol(q, &q, 10) != 0; fit(p); }
    else if (what == 'g') { cef_frame_t *f = b->get_main_frame(b); cef_string_t u = text(q); f->load_url(f, &u); cef_string_utf16_clear(&u); FREE(f); }
    else if (what == 'b') b->go_back(b);
    else if (what == 'f') b->go_forward(b);
    else if (what == 'r') b->reload(b);
    else if (what == 'x') b->stop_load(b);
    else if (what == 'i') h->set_focus(h, 1);
    else if (what == 'z') h->zoom(h, *q == '+' ? CEF_ZOOM_COMMAND_IN : *q == '-' ? CEF_ZOOM_COMMAND_OUT : CEF_ZOOM_COMMAND_RESET);
    else if (what == 'd') h->send_dev_tools_message(h, q, strlen(q));
    else if (what == 'h') give(p, q);
    else if (what == 'c') { p->id = 0; h->close_browser(h, 1); }
    FREE(h);
}

typedef struct { cef_task_t t; volatile LONG held; char *line; } Task;
static void CEF_CALLBACK task_keep(cef_base_ref_counted_t *b) { InterlockedIncrement(&((Task *)b)->held); }
static int CEF_CALLBACK task_let(cef_base_ref_counted_t *b) {
    Task *t = (Task *)b;
    if (InterlockedDecrement(&t->held)) return 0;
    free(t->line); free(t);
    return 1;
}
static void CEF_CALLBACK task_run(cef_task_t *t) { obey(((Task *)t)->line); }
static void post(char *line) {
    Task *t = calloc(1, sizeof *t);
    if (!t) { free(line); return; }
    base(t, sizeof t->t);
    t->held = 1;
    t->t.base.add_ref = task_keep;
    t->t.base.release = task_let;
    t->t.execute = task_run;
    t->line = line;
    cef_post_task(TID_UI, &t->t);
}

static DWORD WINAPI listen_in(void *arg) {
    (void)arg;
    size_t cap = 65536, n = 0;
    char *buf = malloc(cap);
    for (DWORD k; buf && ReadFile(g_in, buf + n, (DWORD)(cap - n - 1), &k, NULL) && k;) {
        n += k;
        size_t from = 0;
        for (size_t i = 0; i < n; i++) if (buf[i] == '\n') {
            char *line = malloc(i - from + 1);
            if (line && i > from) { memcpy(line, buf + from, i - from); line[i - from] = 0; post(line); } else free(line);
            from = i + 1;
        }
        memmove(buf, buf + from, n - from); n -= from;
        if (n + 2 > cap) { cap *= 2; char *b = realloc(buf, cap); if (!b) break; buf = b; }
    }
    post(calloc(1, 1)); // Vein is gone
    return 0;
}

static void CEF_CALLBACK on_context(cef_browser_process_handler_t *h) {
    (void)h;
    if (g_ready) return;
    g_ready = true;
    say("R", "", 0);
    CloseHandle(CreateThread(NULL, 0, listen_in, NULL, 0, NULL));
}
static int CEF_CALLBACK on_again(cef_browser_process_handler_t *h, cef_command_line_t *c, const cef_string_t *d) { (void)h; (void)d; FREE(c); return 1; }
static cef_browser_process_handler_t g_process;
static cef_browser_process_handler_t *CEF_CALLBACK get_process(cef_app_t *a) { (void)a; return &g_process; }
static void CEF_CALLBACK on_line(cef_app_t *a, const cef_string_t *type, cef_command_line_t *c) {
    (void)a; (void)type;
#ifdef VEIN_WINE
    const char *extra[] = { "no-sandbox", "disable-gpu", "disable-gpu-compositing", "in-process-gpu", "disable-stack-profiler" };
    for (int i = 0; i < 5; i++) { cef_string_t s = text(extra[i]); c->append_switch(c, &s); cef_string_utf16_clear(&s); }
#endif
    FREE(c);
}
static cef_app_t g_app;

static void setup(void) {
    base(&g_load, sizeof g_load); g_load.on_loading_state_change = on_state; g_load.on_load_start = on_start; g_load.on_load_end = on_end;
    base(&g_display, sizeof g_display); g_display.on_address_change = on_address; g_display.on_title_change = on_title;
    base(&g_life, sizeof g_life); g_life.on_before_popup = on_popup; g_life.on_after_created = on_made; g_life.do_close = do_close; g_life.on_before_close = on_gone;
    base(&g_request, sizeof g_request); g_request.on_open_urlfrom_tab = from_tab; g_request.on_render_process_terminated = on_crash;
    base(&g_keys, sizeof g_keys); g_keys.on_pre_key_event = on_key;
    base(&g_focus, sizeof g_focus); g_focus.on_take_focus = on_lost; g_focus.on_set_focus = on_want; g_focus.on_got_focus = on_got;
    base(&g_down, sizeof g_down); g_down.can_download = may_load; g_down.on_before_download = on_download; g_down.on_download_updated = on_loaded;
    base(&g_watch, sizeof g_watch); g_watch.on_dev_tools_message = dt_any; g_watch.on_dev_tools_method_result = dt_answer; g_watch.on_dev_tools_event = dt_event;
    g_watch.on_dev_tools_agent_attached = dt_on; g_watch.on_dev_tools_agent_detached = dt_on;
    base(&g_files, sizeof g_files); g_files.on_file_dialog = on_files;
    base(&g_client, sizeof g_client);
    g_client.get_load_handler = get_load; g_client.get_display_handler = get_display; g_client.get_life_span_handler = get_life; g_client.get_request_handler = get_request;
    g_client.get_keyboard_handler = get_keys; g_client.get_focus_handler = get_focus; g_client.get_download_handler = get_down; g_client.get_dialog_handler = get_files;
    base(&g_process, sizeof g_process); g_process.on_context_initialized = on_context; g_process.on_already_running_app_relaunch = on_again;
    base(&g_app, sizeof g_app); g_app.get_browser_process_handler = get_process; g_app.on_before_command_line_processing = on_line;
}

#ifdef VEIN_WINE
#include "wine.h"
#endif

__declspec(dllexport) int RunWinMain(HINSTANCE inst, LPWSTR line, int show, void *sandbox, cef_version_info_t *version) {
    (void)line; (void)show; (void)version;
    cef_api_hash(CEF_API_VERSION, 0);
    setup();
#ifdef VEIN_WINE
    fill_in();
#endif
    cef_main_args_t args = { .instance = inst };
    int code = cef_execute_process(&args, &g_app, sandbox);
    if (code >= 0) return code;

    InitializeCriticalSection(&g_say);
    g_out = GetStdHandle(STD_OUTPUT_HANDLE);
    g_in = GetStdHandle(STD_INPUT_HANDLE);
    // Only Vein starts this. On its own it has nothing to do.
    if (GetFileType(g_in) != FILE_TYPE_PIPE || GetFileType(g_out) != FILE_TYPE_PIPE) return 1;

    cef_settings_t st = { .size = sizeof st };
#ifdef VEIN_WINE
    st.no_sandbox = 1;
#else
    if (!sandbox) return 2; // never without it
#endif
    wchar_t data[1000] = L"";
    if (GetEnvironmentVariableW(L"VEIN_WEB_DATA", data, 1000)) {
        cef_string_utf16_set((const char16_t *)data, wcslen(data), &st.root_cache_path, 1);
        cef_string_utf16_set((const char16_t *)data, wcslen(data), &st.cache_path, 1);
    }
    st.persist_session_cookies = 1;
    st.log_severity = LOGSEVERITY_DISABLE;
#ifdef VEIN_WINE
    st.log_severity = LOGSEVERITY_INFO;
    cef_string_utf8_to_utf16("Z:\\tmp\\cef.log", 14, &st.log_file);
#endif
    st.background_color = 0xffffffff;
    st.command_line_args_disabled = 1;
    if (!cef_initialize(&args, &st, &g_app, sandbox)) return 3;
    cef_run_message_loop();
    cef_shutdown();
    return 0;
}
