// Writes ZIP archives: names in UTF-8, files of any size, links kept as links.
#pragma once
#include <stdint.h>
#include <stdio.h>
typedef struct VeinZip VeinZip;
VeinZip *vein_zip_open(FILE *out);
// `mode` is a Unix mode with its type bits. A folder's name ends in a slash.
int vein_zip_begin(VeinZip *z, const char *name, uint32_t mode, int64_t when, uint64_t size);
int vein_zip_data(VeinZip *z, const uint8_t *p, size_t n);
int vein_zip_end(VeinZip *z);
int vein_zip_close(VeinZip *z); // frees it either way; 1 when every byte was written
uint64_t vein_zip_size(VeinZip *z);
