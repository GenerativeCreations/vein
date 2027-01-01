#include "brain.c"
// archives BASE ARCHIVE SCRIPT: unpack, run the script inside the folder, flush, print what was told
int main(int c, char **v) {
    (void)c; uint8_t out[4000]; char dir[4200], up[4100]; setenv("VEIN_BRAIN", v[1], 1);
    uint64_t n = vein_den((uint8_t *)v[1], strlen(v[1]), out, sizeof out); char kept[3000]; snprintf(kept, sizeof kept, "%s/kept", v[1]); mkdir(kept, 0700);
    vein_keep_place((uint8_t *)kept, strlen(kept));
    snprintf(up, sizeof up, "%.*s/1", (int)n, out); mkdir(up, 0700); snprintf(dir, sizeof dir, "%s/%s", up, strrchr(v[2], '/') + 1);
    uint32_t w = vein_unpack((uint8_t *)v[2], strlen(v[2]), (uint8_t *)dir, strlen(dir)); uint64_t b, f; int s; while ((s = vein_unpacked(w, &b, &f)) == 1) nap(10);
    if (s != 2) printf("unpack %d\n", s);
    for (int i = 3; i < c; i++) {
        char cmd[9000]; snprintf(cmd, sizeof cmd, "cd '%s' && %s", dir, v[i]); if (system(cmd)) printf("script failed\n");
        vein_keep_flush(1); while ((s = vein_keep_flush(0)) == 1) nap(10);
        printf("flush %d\n", s);
        uint8_t t[16000]; uint64_t len; int k; while ((k = vein_keep_told(t, sizeof t, &len))) { char *l = strchr((char *)t, '\n'); t[len] = 0; printf("told %d%s\n", k, l); }
    }
    vein_den_end(); return 0;
}
