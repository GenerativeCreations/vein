// Plays each file given, jumps and pauses in it, and says what came out.   play_test FILE...
#include "play.c"
#include <stdio.h>
int main(int n, char **v) {
    int bad = 0;
    for (int i = 1; i < n; i++) {
        uint64_t at, len; int32_t film; g_shown = 0;
        int64_t t0 = av_gettime_relative();
        Play *p = vein_play_open(v[i], NULL); int s;
        while ((s = vein_play_state(p, &at, &len, &film)) == LOADING) av_usleep(2000);
        int64_t open = av_gettime_relative() - t0;
        av_usleep(900000); s = vein_play_state(p, &at, &len, &film); uint64_t a1 = at;
        vein_play_do(p, 2, 0); av_usleep(150000); vein_play_state(p, &at, &len, &film); uint64_t a2 = at; av_usleep(200000); int held = (s = vein_play_state(p, &at, &len, &film)) == PAUSED && at == a2;
        int before = g_shown; vein_play_do(p, 3, len * 2 / 3); av_usleep(200000); vein_play_state(p, &at, &len, &film); uint64_t a3 = at; int fresh = !film || g_shown > before;
        vein_play_do(p, 1, 0); for (int k = 0; k < 3000 && (s = vein_play_state(p, &at, &len, &film)) != ENDED && s != FAILED; k++) av_usleep(10000);
        int lit = 0; if (p->bits) for (int k = 0; k < p->w * p->h * 4; k += 401) lit += p->bits[k] > 60;
        int w = p->w, h = p->h; uint64_t end = at;
        vein_play_do(p, 1, 0); av_usleep(150000); int again = vein_play_state(p, &at, &len, &film) == PLAYING && at < 1000;
        vein_play_close(p);
        int ok = s == ENDED && held && a1 > 600 && a1 < 1100 && fresh && again && (a3 == 0 || (a3 + 60 >= len * 2 / 3 && a3 <= len * 2 / 3 + 60)) && (film ? g_shown > 20 && lit > 50 : g_loud > 20);
        bad += !ok;
        const char *name = strrchr(v[i], '/');
        printf("%-4s %-12s open %3d ms, 0.9 s in: %4d, held %d, jump %d of %d, end %d, again %d, film %dx%d shown %d lit %d, loud %.0f\n", ok ? "ok" : "BAD", name ? name + 1 : v[i], (int)(open / 1000), (int)a1, held, (int)a3, (int)len, (int)end, again, w, h, g_shown, lit, g_loud);
    }
    return bad != 0;
}
