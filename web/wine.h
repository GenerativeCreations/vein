// Test builds only: lets Chromium run under Wine, which lacks a few calls it insists on.
static BOOL WINAPI no_affinity(HWND h, DWORD *a) { (void)h; *a = 0; return TRUE; }
static uint64_t WINAPI nothing(void) { SetLastError(ERROR_CALL_NOT_IMPLEMENTED); return 0; }
static void fill_in(void) {
    uint8_t *m = (uint8_t *)GetModuleHandleW(L"libcef.dll");
    IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(m + ((IMAGE_DOS_HEADER *)m)->e_lfanew);
    struct { DWORD attr, name, mod, iat, names, bound, unload, time; } *d = (void *)(m + nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT].VirtualAddress);
    for (; d->name; d++) {
        uint64_t *n = (uint64_t *)(m + d->names); void **t = (void **)(m + d->iat);
        HMODULE lib = LoadLibraryA((char *)m + d->name);
        for (; *n; n++, t++) {
            if (*n >> 63) continue;
            const char *name = (char *)m + *n + 2;
            void *to = !strcmp(name, "GetWindowDisplayAffinity") ? (void *)no_affinity : lib && GetProcAddress(lib, name) ? NULL : (void *)nothing;
            DWORD o;
            if (to) { VirtualProtect(t, 8, PAGE_READWRITE, &o); *t = to; VirtualProtect(t, 8, o, &o); }
        }
    }
}
