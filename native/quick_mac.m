// What the quick search bar needs of macOS besides Blood's window and shortcut: Spotlight's own
// shortcut, turned off only when the person picks it for Vein, and given back afterwards.
#import <AppKit/AppKit.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdint.h>

// macOS counts its own shortcuts. 64 is "Show Spotlight search", and a change outlives the program that made it.
enum { SPOTLIGHT = 64 };

static int spotlight(bool on) {
    // No public call does this. Where these two are gone, Vein says how to do it by hand.
    static CGError (*set)(int, bool); static bool (*is)(int);
    if (!set) { set = (CGError (*)(int, bool))dlsym(RTLD_DEFAULT, "CGSSetSymbolicHotKeyEnabled"); is = (bool (*)(int))dlsym(RTLD_DEFAULT, "CGSIsSymbolicHotKeyEnabled"); }
    if (!set || !is) return 0;
    if (is(SPOTLIGHT) == on) return on ? 1 : 2;
    return set(SPOTLIGHT, on) == kCGErrorSuccess && is(SPOTLIGHT) == on;
}

int32_t vein_programs(uint8_t *out, size_t cap, uint64_t *len) { (void)out; (void)cap; *len = 0; return 0; }
int32_t vein_quick(uint32_t what, uint64_t host) {
    (void)host;
    @autoreleasepool { return what == 6 ? spotlight(false) : what == 7 ? spotlight(true) : 0; }
}
