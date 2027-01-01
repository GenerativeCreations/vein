// The first page of a PDF as a picture, through the reader that comes with Windows. Its interfaces are
// written out here because the free headers lack them; layouts are Microsoft's, from windows-rs.
#include <windows.h>
#include <objbase.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <wincodec.h>
#include <stdbool.h>
#include <string.h>
#include <wchar.h>
#include <stdint.h>
#include <stdlib.h>

// Every one of these starts with the same six calls; only the numbered rest differs.
typedef struct Any { void **calls; } Any;
#define CALL(o, n, ...) ((HRESULT (STDMETHODCALLTYPE *)(Any *, __VA_ARGS__))(o)->calls[n])
#define LET(o) do { if (o) { ((ULONG (STDMETHODCALLTYPE *)(Any *))(o)->calls[2])(o); (o) = NULL; } } while (0)

// Microsoft's own uuid.lib lacks this one; MinGW's has it.
static const GUID PICTURES = { 0xec5ec8a9, 0xc395, 0x4314, { 0x9c, 0x77, 0x54, 0xd7, 0xa9, 0x35, 0xff, 0x70 } };
static const GUID READER = { 0x433a0b5f, 0xc007, 0x4788, { 0x90, 0xf2, 0x08, 0x14, 0x3d, 0x92, 0x25, 0x99 } };
static const GUID CHOICES = { 0x3c98056f, 0xb7cf, 0x4c29, { 0x9a, 0x04, 0x52, 0xd9, 0x02, 0x67, 0xf4, 0x25 } };
static const GUID ASYNC = { 0x00000036, 0, 0, { 0xc0, 0, 0, 0, 0, 0, 0, 0x46 } };
static const GUID RSTREAM = { 0x905a0fe1, 0xbc53, 0x11df, { 0x8c, 0x49, 0x00, 0x1e, 0x4f, 0xc6, 0x86, 0xda } };

static HRESULT (WINAPI *make_text)(const wchar_t *, UINT32, HSTR *);
static HRESULT (WINAPI *drop_text)(HSTR);
static HRESULT (WINAPI *get_factory)(HSTR, REFIID, void **);
static HRESULT (WINAPI *make_one)(HSTR, Any **);
static HRESULT (WINAPI *file_stream)(const wchar_t *, DWORD, REFIID, void **);
static HRESULT (WINAPI *over_stream)(IStream *, int, REFIID, void **);

// Waits a while for something Windows does on its own threads.
static bool finished(Any *job) {
    Any *info = NULL;
    int state = 0;
    if (FAILED(CALL(job, 0, REFIID, void **)(job, &ASYNC, (void **)&info))) return false;
    for (int i = 0; i < 400; i++) {
        if (FAILED(CALL(info, 7, int *)(info, &state)) || state != 0) break;
        Sleep(10);
    }
    if (state == 0) ((HRESULT (STDMETHODCALLTYPE *)(Any *))info->calls[9])(info); // too slow: call it off
    LET(info);
    return state == 1;
}

// The reader sizes pages by the screen's scale, so at 150% they come back larger than asked.
static bool fit(UINT *w, UINT *h, UINT side) {
    UINT big = *w > *h ? *w : *h;
    if (big > side) { *w = (UINT)((uint64_t)*w * side / big); *h = (UINT)((uint64_t)*h * side / big); }
    if (!*w) *w = 1;
    if (!*h) *h = 1;
    return true;
}

static uint8_t *unpack(IStream *in, int side) {
    IWICImagingFactory *f = NULL; IWICBitmapDecoder *d = NULL; IWICBitmapFrameDecode *fr = NULL; IWICFormatConverter *c = NULL; IWICBitmapScaler *z = NULL;
    uint8_t *px = NULL, *out = NULL;
    UINT w = 0, h = 0;
    LARGE_INTEGER zero = { 0 };
    IStream_Seek(in, zero, STREAM_SEEK_SET, NULL);
    if (SUCCEEDED(CoCreateInstance(&CLSID_WICImagingFactory, NULL, CLSCTX_INPROC_SERVER, &PICTURES, (void **)&f))
        && SUCCEEDED(IWICImagingFactory_CreateDecoderFromStream(f, in, NULL, WICDecodeMetadataCacheOnDemand, &d)) && SUCCEEDED(IWICBitmapDecoder_GetFrame(d, 0, &fr))
        && SUCCEEDED(IWICBitmapFrameDecode_GetSize(fr, &w, &h)) && w > 0 && h > 0 && fit(&w, &h, (UINT)side)
        && SUCCEEDED(IWICImagingFactory_CreateBitmapScaler(f, &z)) && SUCCEEDED(IWICBitmapScaler_Initialize(z, (IWICBitmapSource *)fr, w, h, WICBitmapInterpolationModeFant))
        // Converted last: the scaler may hand over another order of colours than it was given.
        && SUCCEEDED(IWICImagingFactory_CreateFormatConverter(f, &c))
        && SUCCEEDED(IWICFormatConverter_Initialize(c, (IWICBitmapSource *)z, &GUID_WICPixelFormat32bppBGRA, WICBitmapDitherTypeNone, NULL, 0, WICBitmapPaletteTypeCustom))
        && (px = malloc((size_t)w * h * 4)) && (out = calloc((size_t)side * side, 4))) {
        if (SUCCEEDED(IWICFormatConverter_CopyPixels(c, NULL, w * 4, w * h * 4, px))) {
            for (size_t i = 0; i < (size_t)w * h * 4; i += 4) { uint8_t t = px[i]; px[i] = px[i + 2]; px[i + 2] = t; }
            for (UINT y = 0; y < h; y++) memcpy(out + ((size_t)(y + (side - h) / 2) * side + (side - w) / 2) * 4, px + (size_t)y * w * 4, (size_t)w * 4);
        } else { free(out); out = NULL; }
    }
    if (z) IWICBitmapScaler_Release(z);
    if (c) IWICFormatConverter_Release(c);
    if (fr) IWICBitmapFrameDecode_Release(fr);
    if (d) IWICBitmapDecoder_Release(d);
    if (f) IWICImagingFactory_Release(f);
    free(px);
    return out;
}

static uint8_t *draw_page(const wchar_t *path, int side) {
    static const wchar_t DOC[] = L"Windows.Data.Pdf.PdfDocument", HOW[] = L"Windows.Data.Pdf.PdfPageRenderOptions";
    HMODULE base = LoadLibraryW(L"combase.dll"), core = LoadLibraryW(L"shcore.dll");
    if (!base || !core) return NULL;
    make_text = (void *)GetProcAddress(base, "WindowsCreateString"); drop_text = (void *)GetProcAddress(base, "WindowsDeleteString");
    get_factory = (void *)GetProcAddress(base, "RoGetActivationFactory"); make_one = (void *)GetProcAddress(base, "RoActivateInstance");
    file_stream = (void *)GetProcAddress(core, "CreateRandomAccessStreamOnFile"); over_stream = (void *)GetProcAddress(core, "CreateRandomAccessStreamOverStream");
    if (!make_text || !drop_text || !get_factory || !make_one || !file_stream || !over_stream) return NULL;
    HSTR a = NULL, b = NULL;
    Any *reader = NULL, *in = NULL, *job = NULL, *doc = NULL, *page = NULL, *one = NULL, *how = NULL, *to = NULL, *draw = NULL;
    IStream *mem = NULL;
    uint8_t *out = NULL;
    struct { float w, h; } size = { 0, 0 };
    make_text(DOC, (UINT32)wcslen(DOC), &a); make_text(HOW, (UINT32)wcslen(HOW), &b);
    if (SUCCEEDED(get_factory(a, &READER, (void **)&reader)) && SUCCEEDED(file_stream(path, 0, &RSTREAM, (void **)&in))
        && SUCCEEDED(CALL(reader, 8, void *, Any **)(reader, in, &job)) && finished(job) && SUCCEEDED(CALL(job, 8, Any **)(job, &doc)) && doc
        && SUCCEEDED(CALL(doc, 6, UINT32, Any **)(doc, 0, &page)) && page
        && SUCCEEDED(CALL(page, 10, void *)(page, &size)) && size.w > 0 && size.h > 0
        && SUCCEEDED(make_one(b, &one)) && SUCCEEDED(CALL(one, 0, REFIID, void **)(one, &CHOICES, (void **)&how))) {
        UINT32 w = size.w >= size.h ? (UINT32)side : (UINT32)(side * size.w / size.h), h = size.w >= size.h ? (UINT32)(side * size.h / size.w) : (UINT32)side;
        CALL(how, 9, UINT32)(how, w ? w : 1); CALL(how, 11, UINT32)(how, h ? h : 1);
        mem = SHCreateMemStream(NULL, 0);
        if (mem && SUCCEEDED(over_stream(mem, 0, &RSTREAM, (void **)&to)) && SUCCEEDED(CALL(page, 7, void *, void *, Any **)(page, to, how, &draw)) && finished(draw))
            out = unpack(mem, side);
    }
    LET(draw); LET(to); LET(how); LET(one); LET(page); LET(doc); LET(job); LET(in); LET(reader);
    if (mem) IStream_Release(mem);
    drop_text(a); drop_text(b);
    return out;
}

// Drawing happens in a second, short-lived Vein: `Vein.exe --pdf SIDE FILE` writes the pixels to its
// output and ends. So a PDF that upsets the reader costs a picture, and never the window.
static wchar_t *g_path;
static int g_side;
static DWORD WINAPI draw_work(void *arg) {
    (void)arg;
    CoInitializeEx(NULL, COINIT_MULTITHREADED);
    uint8_t *px = draw_page(g_path, g_side);
    DWORD all = (DWORD)g_side * (DWORD)g_side * 4, at = 0, n = 0;
    while (px && at < all && WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), px + at, all - at, &n, NULL) && n) at += n;
    // Ended here on purpose: Windows' reader can fail while it is being put away.
    TerminateProcess(GetCurrentProcess(), px && at == all ? 0 : 3);
    return 0;
}

int32_t vein_pdf_child(void) {
    int n = 0;
    wchar_t **v = CommandLineToArgvW(GetCommandLineW(), &n);
    if (!v || n != 4 || (g_side = _wtoi(v[2])) < 16 || g_side > 2048) return 2;
    g_path = v[3];
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
    HANDLE t = CreateThread(NULL, 0, draw_work, NULL, 0, NULL);
    if (t) WaitForSingleObject(t, 8000);
    TerminateProcess(GetCurrentProcess(), 4);
    return 4;
}

// `side` by `side` pixels, RGBA, with the first page in the middle; NULL when it cannot be drawn.
uint8_t *vein_pdf_small(const wchar_t *path, int side) {
    wchar_t me[1024], whole[2048];
    if (GetFullPathNameW(path, 2048, whole, NULL) - 1 < 2047) path = whole; // one kind of slash
    SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, TRUE };
    HANDLE from = NULL, to = NULL;
    size_t room = wcslen(path) + 1100, all = (size_t)side * side * 4, at = 0;
    wchar_t *line = calloc(room, sizeof *line);
    uint8_t *px = malloc(all);
    if (line && px && GetModuleFileNameW(NULL, me, 1024) && CreatePipe(&from, &to, &sa, 1 << 20)) {
        SetHandleInformation(from, HANDLE_FLAG_INHERIT, 0);
        swprintf(line, room, L"\"%ls\" --pdf %d \"%ls\"", me, side, path);
        STARTUPINFOW si = { .cb = sizeof si, .dwFlags = STARTF_USESTDHANDLES, .hStdOutput = to };
        PROCESS_INFORMATION pi = { 0 };
        if (CreateProcessW(me, line, NULL, NULL, TRUE, CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS, NULL, NULL, &si, &pi)) {
            CloseHandle(to); to = NULL;
            for (ULONGLONG stop = GetTickCount64() + 10000; at < all && GetTickCount64() < stop;) {
                DWORD ready = 0, n = 0;
                if (!PeekNamedPipe(from, NULL, 0, NULL, &ready, NULL)) break; // it has ended
                if (!ready) { Sleep(5); continue; }
                if (!ReadFile(from, px + at, (DWORD)(all - at), &n, NULL)) break;
                at += n;
            }
            if (WaitForSingleObject(pi.hProcess, 200) == WAIT_TIMEOUT) TerminateProcess(pi.hProcess, 5);
            CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
        }
    }
    if (to) CloseHandle(to);
    if (from) CloseHandle(from);
    free(line);
    if (at != all) { free(px); px = NULL; }
    return px;
}
