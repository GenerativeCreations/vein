// Vein's own player, a library built from play/, for what the system cannot play.
#pragma once
#include <stddef.h>
#include <stdint.h>
typedef struct {
    uint32_t (*version)(void);
    void *(*open)(const char *path, void *where);   // where: an HWND or a CALayer
    int32_t (*state)(void *p, uint64_t *at, uint64_t *length, int32_t *film);
    void (*order)(void *p, uint32_t what, uint64_t value);
    void (*close)(void *p);
    void (*paint)(void *p, void *dc);               // Windows only
} Player;
const Player *vein_player(void);                    // NULL when this copy of Vein came without it
int vein_is_film(const char *path);                 // by its name: a film without a picture is not played right
