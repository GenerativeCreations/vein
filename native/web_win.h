// A web page inside a window of ours. Chromium does the work, in a process of its own (web/veinweb.c).
#pragma once
#include <windows.h>
#include <stdbool.h>
#include <stdint.h>

typedef struct Web Web;

Web *web_open(uint64_t pane, HWND host, HWND main, const wchar_t *url);
void web_size(Web *w, int width, int height, bool shown);
// 1 loading, 2 ready, 4 failed, 7 no engine on this PC yet.
int web_state(Web *w);
// 10 back, 11 forward, 12 reload, 13 stop, 14 larger, 15 smaller, 16 normal size, 17 take the keyboard.
void web_command(Web *w, uint32_t what);
void web_give(Web *w, char *paths);
void web_go(Web *w, const wchar_t *url);
// The three texts below change under another thread, so hold on while reading them.
void web_hold(bool on);
const char *web_url(const Web *w);
const char *web_title(const Web *w);
const char *web_problem(const Web *w);
bool web_can(const Web *w, bool forward);
void web_close(Web *w);
