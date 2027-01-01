// Loads Vein's own player the first time a file needs it.
#include "player.h"
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#define SYMBOL(m, n) (void *)GetProcAddress(m, n)
#else
#include <dlfcn.h>
#define SYMBOL dlsym
#endif

void *vein_library(const char *tag, const char *name); // ear.c

const Player *vein_player(void) {
    static Player p; static int known = -1;
    if (known < 0) {
        void *m = vein_library("VEINPLY1", "veinplay");
        known = 0;
        if (m) {
            p = (Player){ SYMBOL(m, "vein_play_version"), SYMBOL(m, "vein_play_open"), SYMBOL(m, "vein_play_state"), SYMBOL(m, "vein_play_do"), SYMBOL(m, "vein_play_close"), SYMBOL(m, "vein_play_paint") };
            known = p.version && p.version() == 1 && p.open && p.state && p.order && p.close;
        }
    }
    return known ? &p : NULL;
}

int vein_is_film(const char *path) {
    static const char all[] = " mp4 m4v mov mkv mk3d webm avi wmv mpg mpeg m2v 3gp 3g2 mts m2ts ogv f4v vob ";
    const char *dot = strrchr(path, '.');
    char want[8] = " "; size_t n = 1;
    if (!dot || strlen(dot + 1) > 5) return 0;
    for (const char *c = dot + 1; *c; c++) want[n++] = (char)(*c >= 'A' && *c <= 'Z' ? *c + 32 : *c);
    want[n++] = ' '; want[n] = 0;
    return n > 2 && strstr(all, want) != NULL;
}
