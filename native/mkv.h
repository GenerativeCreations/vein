#pragma once
#include <stddef.h>
#include <stdint.h>
// The bytes to put before a Matroska or WebM film to make it an MP4, or NULL. Free them with free().
uint8_t *vein_mkv_head(const char *path, size_t *n);
