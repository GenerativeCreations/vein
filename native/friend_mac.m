// The mouse carries a friend: its window follows the pointer, and stays on a screen.
#import <AppKit/AppKit.h>
#include <math.h>
#include <stdint.h>

void *blood_mac_nswindow(uint64_t host);

static uint64_t g_held; static NSPoint g_from, g_at; // the pointer when it was picked up, and the window's corner then

static int keep(NSWindow *w) {
    NSRect r = w.frame; NSScreen *on = nil; CGFloat best = -1;
    // The screen most of it is on, or the nearest one.
    for (NSScreen *s in NSScreen.screens) {
        NSRect both = NSIntersectionRect(r, s.frame);
        CGFloat dx = NSMidX(r) - fmin(fmax(NSMidX(r), NSMinX(s.frame)), NSMaxX(s.frame)), dy = NSMidY(r) - fmin(fmax(NSMidY(r), NSMinY(s.frame)), NSMaxY(s.frame));
        CGFloat good = both.size.width * both.size.height + 1 / (1 + hypot(dx, dy));
        if (good > best) { best = good; on = s; }
    }
    if (!on) return 0;
    NSRect v = on.visibleFrame;
    NSPoint to = NSMakePoint(fmax(fmin(r.origin.x, NSMaxX(v) - r.size.width), NSMinX(v)), fmax(fmin(r.origin.y, NSMaxY(v) - r.size.height), NSMinY(v)));
    if (!NSEqualPoints(to, r.origin)) [w setFrameOrigin:to];
    return 1;
}

int32_t vein_friend(uint32_t what, uint64_t host) {
    @autoreleasepool {
        NSWindow *w = what ? (__bridge NSWindow *)blood_mac_nswindow(host) : nil;
        if (!what) return 1;
        if (!w) return 0;
        NSPoint p = NSEvent.mouseLocation;
        switch (what) {
        case 1: // on every desktop, but not over a film that has a screen of its own
            w.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary | NSWindowCollectionBehaviorIgnoresCycle | NSWindowCollectionBehaviorFullScreenNone;
            w.level = NSFloatingWindowLevel;
            return 1;
        case 2: g_held = host; g_from = p; g_at = w.frame.origin; return 1;
        case 3:
            if (g_held != host || !(NSEvent.pressedMouseButtons & 1)) { if (g_held == host) g_held = 0; return 0; }
            [w setFrameOrigin:NSMakePoint(g_at.x + p.x - g_from.x, g_at.y + p.y - g_from.y)];
            return 1;
        case 4: return g_held == host && (fabs(p.x - g_from.x) > 3 || fabs(p.y - g_from.y) > 3);
        case 5: return keep(w);
        case 6: return (w.occlusionState & NSWindowOcclusionStateVisible) != 0;
        default: return 0;
        }
    }
}
