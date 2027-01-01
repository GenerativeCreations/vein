// Sound through waveOut, pictures into the pane's own window.
#include <mmsystem.h>

struct Sound { HWAVEOUT out; WAVEHDR head[PIECES]; int16_t data[PIECES][PIECE * 2]; int next; int64_t base; };

static Sound *sound_open(void) {
    Sound *s = calloc(1, sizeof *s);
    WAVEFORMATEX f = { WAVE_FORMAT_PCM, 2, RATE, RATE * 4, 4, 16, 0 };
    if (!s || waveOutOpen(&s->out, WAVE_MAPPER, &f, 0, 0, CALLBACK_NULL) != MMSYSERR_NOERROR) { free(s); return NULL; }
    for (int i = 0; i < PIECES; i++) { s->head[i].lpData = (LPSTR)s->data[i]; s->head[i].dwBufferLength = sizeof s->data[i]; waveOutPrepareHeader(s->out, &s->head[i], sizeof *s->head); s->head[i].dwFlags |= WHDR_DONE; }
    return s;
}
static bool sound_room(Sound *s) { return s->head[s->next].dwFlags & WHDR_DONE; }
static void sound_put(Sound *s, const int16_t *b, int frames) {
    WAVEHDR *h = &s->head[s->next];
    memcpy(s->data[s->next], b, (size_t)frames * 4);
    h->dwBufferLength = (DWORD)frames * 4;
    h->dwFlags &= ~(DWORD)WHDR_DONE;
    // A card that went away takes nothing more. The file still runs to its end, in silence.
    if (waveOutWrite(s->out, h, sizeof *h) != MMSYSERR_NOERROR) { h->dwFlags |= WHDR_DONE; s->base += frames; Sleep((DWORD)frames * 1000 / RATE); }
    s->next = (s->next + 1) % PIECES;
}
static int64_t sound_played(Sound *s) {
    MMTIME t = { .wType = TIME_SAMPLES };
    if (waveOutGetPosition(s->out, &t, sizeof t) != MMSYSERR_NOERROR) return s->base;
    return s->base + (t.wType == TIME_SAMPLES ? t.u.sample : t.wType == TIME_BYTES ? t.u.cb / 4 : 0);
}
static void sound_pause(Sound *s, bool still) { if (still) waveOutPause(s->out); else waveOutRestart(s->out); }
static void sound_clear(Sound *s) { waveOutReset(s->out); s->next = 0; s->base = 0; }
static void sound_volume(Sound *s, float v) { DWORD k = (DWORD)(v * 65535.0f); waveOutSetVolume(s->out, k | k << 16); }
static void sound_close(Sound *s) {
    waveOutReset(s->out);
    for (int i = 0; i < PIECES; i++) waveOutUnprepareHeader(s->out, &s->head[i], sizeof *s->head);
    waveOutClose(s->out); free(s);
}

static void screen_size(Play *p, int w, int h, int *to_w, int *to_h) {
    RECT r; GetClientRect(p->where, &r);
    if (r.right < 2 || r.bottom < 2) { *to_w = w; *to_h = h; return; }
    bool wide = (int64_t)w * r.bottom > (int64_t)h * r.right;
    *to_w = wide ? r.right : (int)((int64_t)r.bottom * w / h); *to_h = wide ? (int)((int64_t)r.right * h / w) : r.bottom;
}
static void screen_show(Play *p) { InvalidateRect(p->where, NULL, FALSE); }

// Called by the window when it is painted.
SHARED void vein_play_paint(void *h, HDC dc) {
    Play *p = h; RECT r; GetClientRect(p->where, &r);
    lock_on(&p->lock);
    int w = 0, k = 0, x = 0, y = 0;
    if (p->bits && p->w > 0 && r.right > 0 && r.bottom > 0) {
        bool wide = (int64_t)p->w * r.bottom > (int64_t)p->h * r.right;
        w = wide ? r.right : (int)((int64_t)r.bottom * p->w / p->h); k = wide ? (int)((int64_t)r.right * p->h / p->w) : r.bottom;
        x = (r.right - w) / 2; y = (r.bottom - k) / 2;
        BITMAPINFO b = { .bmiHeader = { sizeof(BITMAPINFOHEADER), p->w, -p->h, 1, 32, BI_RGB, 0, 0, 0, 0, 0 } };
        SetStretchBltMode(dc, COLORONCOLOR);
        StretchDIBits(dc, x, y, w, k, 0, 0, p->w, p->h, p->bits, &b, DIB_RGB_COLORS, SRCCOPY);
    }
    lock_off(&p->lock);
    HBRUSH black = GetStockObject(BLACK_BRUSH);
    RECT side[4] = { { 0, 0, r.right, y }, { 0, y + k, r.right, r.bottom }, { 0, y, x, y + k }, { x + w, y, r.right, y + k } };
    for (int i = 0; i < 4; i++) if (side[i].right > side[i].left && side[i].bottom > side[i].top) FillRect(dc, &side[i], black);
}
