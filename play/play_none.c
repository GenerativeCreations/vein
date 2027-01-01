// For the tests on Linux: a card that keeps time and plays nothing.
struct Sound { int64_t put, from, before; bool still; double loud; };
static Sound *sound_open(void) { return calloc(1, sizeof(Sound)); }
static int64_t sound_played(Sound *s) {
    int64_t n = s->before + (s->from && !s->still ? av_rescale(av_gettime_relative() - s->from, RATE, 1000000) : 0);
    if (n > s->put) { n = s->before = s->put; s->from = av_gettime_relative(); }
    return n;
}
static bool sound_room(Sound *s) { return s->put - sound_played(s) < PIECE * PIECES; }
static void sound_put(Sound *s, const int16_t *b, int frames) {
    sound_played(s); if (!s->from) s->from = av_gettime_relative();
    for (int i = 0; i < frames * 2; i++) s->loud += b[i] < 0 ? -b[i] : b[i];
    s->put += frames;
}
static void sound_pause(Sound *s, bool still) { s->before = sound_played(s); s->from = s->put ? av_gettime_relative() : 0; s->still = still; }
static void sound_clear(Sound *s) { s->put = s->before = s->from = 0; }
static void sound_volume(Sound *s, float v) { (void)s; (void)v; }
static double g_loud; static int64_t g_put;
static void sound_close(Sound *s) { g_loud = s->put ? s->loud / (double)(s->put * 2) : 0; g_put = s->put; free(s); }
static void screen_size(Play *p, int w, int h, int *to_w, int *to_h) { (void)p; *to_w = w; *to_h = h; }
static int g_shown;
static void screen_show(Play *p) { (void)p; g_shown++; }
