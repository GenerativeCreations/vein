// Files going to and coming from other Mac apps: dragging, AirDrop, Finder's tags, what was opened
// lately, and what Finder's Get Info knows.
#import <AppKit/AppKit.h>
#import <CoreServices/CoreServices.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <objc/runtime.h>
#include <stdint.h>
#include <sys/stat.h>
#include <pwd.h>

static NSWindow *g_window;
static NSString *text(const uint8_t *p, size_t n) { return [[NSString alloc] initWithBytes:p length:n encoding:NSUTF8StringEncoding] ?: @""; }
static uint64_t put(NSString *s, uint8_t *out, size_t cap) {
    NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding];
    if (!d || d.length > cap) return 0;
    memcpy(out, d.bytes, d.length);
    return d.length;
}
static NSMutableArray<NSURL *> *urls(const uint8_t *p, size_t n) {
    NSMutableArray *a = [NSMutableArray new];
    for (NSString *s in [text(p, n) componentsSeparatedByString:@"\n"]) if (s.length) [a addObject:[NSURL fileURLWithPath:s]];
    return a;
}

// ---- files let go over Vein

static struct { NSString *paths; NSPoint at; int how; } g_drop;
static BOOL g_own; // the drag began in Vein

static NSDragOperation offer(id me, SEL c, id<NSDraggingInfo> i) {
    (void)me; (void)c;
    if (![i.draggingPasteboard canReadObjectForClasses:@[ NSURL.class ] options:@{ NSPasteboardURLReadingFileURLsOnlyKey : @YES }]) return NSDragOperationNone;
    NSDragOperation can = i.draggingSourceOperationMask;
    if (g_own && (can & NSDragOperationMove) && !(NSEvent.modifierFlags & NSEventModifierFlagOption)) return NSDragOperationMove;
    return can & NSDragOperationCopy ? NSDragOperationCopy : can & NSDragOperationGeneric ? NSDragOperationGeneric : NSDragOperationNone;
}
static BOOL ready(id me, SEL c, id<NSDraggingInfo> i) { return offer(me, c, i) != NSDragOperationNone; }
static BOOL let_go(id me, SEL c, id<NSDraggingInfo> i) {
    NSDragOperation what = offer(me, c, i);
    NSArray<NSURL *> *all = [i.draggingPasteboard readObjectsForClasses:@[ NSURL.class ] options:@{ NSPasteboardURLReadingFileURLsOnlyKey : @YES }];
    NSMutableArray *paths = [NSMutableArray new];
    for (NSURL *u in all) if (u.path) [paths addObject:u.path];
    if (what == NSDragOperationNone || !paths.count) return NO;
    NSView *v = g_window.contentView; NSPoint p = [v convertPoint:i.draggingLocation fromView:nil];
    if (!v.isFlipped) p.y = v.bounds.size.height - p.y;
    g_drop.paths = [paths componentsJoinedByString:@"\n"]; g_drop.at = p; g_drop.how = what == NSDragOperationMove ? 2 : 1;
    // Wakes Vein's loop, which would otherwise look half a second later.
    [NSApp postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:g_window.windowNumber context:nil subtype:0 data1:0 data2:0] atStart:NO];
    return YES;
}

// ---- files Finder hands over: a double-click on one, "Open With", or one let go over the Dock icon

static NSMutableArray<NSString *> *g_opened;
static void handed(NSArray<NSURL *> *all) {
    if (!g_opened) g_opened = [NSMutableArray new];
    for (NSURL *u in all) if (u.isFileURL && u.path) [g_opened addObject:u.path];
    [NSApp activateIgnoringOtherApps:YES];
    if (g_window.miniaturized) [g_window deminiaturize:nil];
    [NSApp postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:g_window.windowNumber context:nil subtype:0 data1:0 data2:0] atStart:NO];
}
static void open_urls(id me, SEL c, NSApplication *a, NSArray<NSURL *> *all) { (void)me; (void)c; (void)a; handed(all); }

@interface VeinDoor : NSObject
@end
@implementation VeinDoor
- (void)opened:(NSAppleEventDescriptor *)e with:(NSAppleEventDescriptor *)answer {
    (void)answer;
    NSAppleEventDescriptor *list = [e paramDescriptorForKeyword:keyDirectObject]; NSMutableArray *all = [NSMutableArray new];
    if (list.descriptorType != typeAEList) { NSURL *u = [list coerceToDescriptorType:typeFileURL].fileURLValue; if (u) [all addObject:u]; }
    for (NSInteger i = 1; i <= list.numberOfItems; i++) { NSURL *u = [[list descriptorAtIndex:i] coerceToDescriptorType:typeFileURL].fileURLValue; if (u) [all addObject:u]; }
    handed(all);
}
@end
static void listen_for_files(void) {
    static VeinDoor *door; if (!door) door = [VeinDoor new];
    [NSAppleEventManager.sharedAppleEventManager setEventHandler:door andSelector:@selector(opened:with:) forEventClass:kCoreEventClass andEventID:kAEOpenDocuments];
}
// The file that started Vein comes before there is a window, so this listens from the first moment. Blood owns
// the app object and its delegate; whichever way macOS passes the file on, it ends up in `handed`.
__attribute__((constructor)) static void listen_early(void) {
    [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationWillFinishLaunchingNotification object:nil queue:nil usingBlock:^(NSNotification *n) {
        (void)n;
        id d = NSApp.delegate; if (d) class_addMethod(object_getClass(d), @selector(application:openURLs:), (IMP)open_urls, "v@:@@");
        listen_for_files();
    }];
}

void vein_give_ready(NSWindow *w) {
    g_window = w;
    listen_for_files();
    // Blood's view does not take drops itself, so it learns to here.
    Class k = object_getClass(w.contentView);
    if (!k) return;
    class_addMethod(k, @selector(draggingEntered:), (IMP)offer, "Q@:@");
    class_addMethod(k, @selector(draggingUpdated:), (IMP)offer, "Q@:@");
    class_addMethod(k, @selector(prepareForDragOperation:), (IMP)ready, "B@:@");
    class_addMethod(k, @selector(performDragOperation:), (IMP)let_go, "B@:@");
    [w.contentView registerForDraggedTypes:@[ NSPasteboardTypeFileURL ]];
}
// 1 copy them, 2 move them, 3 open them, 0 none.
int32_t vein_drop_take(uint8_t *out, size_t cap, uint64_t *len, float *x, float *y) {
    *len = 0;
    if (!g_drop.paths && g_opened.count) {
        @autoreleasepool {
            while (g_opened.count && !(*len = put([g_opened componentsJoinedByString:@"\n"], out, cap))) [g_opened removeLastObject];
            [g_opened removeAllObjects];
            return *len ? 3 : 0;
        }
    }
    if (!g_drop.paths) return 0;
    @autoreleasepool {
        *len = put(g_drop.paths, out, cap); *x = (float)g_drop.at.x; *y = (float)g_drop.at.y;
        g_drop.paths = nil;
        return *len ? g_drop.how : 0;
    }
}

// ---- files dragged out of Vein

@interface VeinGiver : NSObject <NSDraggingSource>
@end
@implementation VeinGiver
// Other apps may copy or link, never move, so nothing leaves its folder this way. Vein itself may.
- (NSDragOperation)draggingSession:(NSDraggingSession *)s sourceOperationMaskForDraggingContext:(NSDraggingContext)where {
    (void)s; return NSDragOperationCopy | NSDragOperationLink | NSDragOperationGeneric | (where == NSDraggingContextWithinApplication ? NSDragOperationMove : 0);
}
- (void)draggingSession:(NSDraggingSession *)s endedAtPoint:(NSPoint)p operation:(NSDragOperation)o {
    (void)s; (void)p; (void)o; g_own = NO;
    // The drag kept the button's release to itself; Vein's window still waits for it.
    [NSApp postEvent:[NSEvent mouseEventWithType:NSEventTypeLeftMouseUp location:NSMakePoint(-10, -10) modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:g_window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:0] atStart:NO];
}
@end

int32_t vein_drag_out(const uint8_t *p, size_t n) {
    static VeinGiver *giver;
    @autoreleasepool {
        NSArray<NSURL *> *all = urls(p, n); NSView *v = g_window.contentView;
        if (!all.count || !v || !(NSEvent.pressedMouseButtons & 1)) return 0;
        if (!giver) giver = [VeinGiver new];
        NSPoint at = g_window.mouseLocationOutsideOfEventStream, here = [v convertPoint:at fromView:nil];
        NSMutableArray *items = [NSMutableArray new];
        for (NSURL *u in all) {
            NSDraggingItem *i = [[NSDraggingItem alloc] initWithPasteboardWriter:u];
            NSImage *pic = [NSWorkspace.sharedWorkspace iconForFile:u.path];
            [i setDraggingFrame:NSMakeRect(here.x - 20, here.y - 20, 40, 40) contents:items.count < 12 ? pic : nil];
            [items addObject:i];
        }
        NSEvent *e = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDragged location:at modifierFlags:NSEvent.modifierFlags timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:g_window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1];
        g_own = YES;
        NSDraggingSession *s = [v beginDraggingSessionWithItems:items event:e source:giver];
        if (!s) { g_own = NO; return 0; }
        s.draggingFormation = NSDraggingFormationPile;
        return 1;
    }
}

int32_t vein_airdrop(const uint8_t *p, size_t n) {
    @autoreleasepool {
        NSArray *all = urls(p, n); NSSharingService *a = [NSSharingService sharingServiceNamed:NSSharingServiceNameSendViaAirDrop];
        if (!all.count || ![a canPerformWithItems:all]) return 0;
        [a performWithItems:all];
        return 1;
    }
}

// ---- Finder's tags, one a line

uint64_t vein_tags_get(const uint8_t *p, size_t n, uint8_t *out, size_t cap) {
    @autoreleasepool {
        NSArray<NSString *> *tags = nil; NSString *s = text(p, n);
        if (!s.length || ![[NSURL fileURLWithPath:s] getResourceValue:&tags forKey:NSURLTagNamesKey error:NULL] || !tags.count) return 0;
        return put([tags componentsJoinedByString:@"\n"], out, cap);
    }
}
int32_t vein_tags_put(const uint8_t *p, size_t n, const uint8_t *tags, size_t m) {
    @autoreleasepool {
        NSString *s = text(p, n), *t = text(tags, m);
        return s.length && [[NSURL fileURLWithPath:s] setResourceValue:t.length ? [t componentsSeparatedByString:@"\n"] : @[] forKey:NSURLTagNamesKey error:NULL];
    }
}

// ---- Get Info: `label|value` lines

uint64_t vein_info(const uint8_t *p, size_t n, uint8_t *out, size_t cap) {
    @autoreleasepool {
        NSString *path = text(p, n); struct stat st;
        if (!path.length || lstat(path.fileSystemRepresentation, &st) != 0) return 0;
        NSURL *u = [NSURL fileURLWithPath:path]; NSMutableString *s = [NSMutableString new];
        NSDateFormatter *f = [NSDateFormatter new]; f.dateStyle = NSDateFormatterMediumStyle; f.timeStyle = NSDateFormatterShortStyle;
        NSString *kind = nil; NSDate *d = nil; NSNumber *b = nil;
        void (^add)(NSString *, NSString *) = ^(NSString *l, NSString *v) { if (v.length) [s appendFormat:@"%@|%@\n", l, [v stringByReplacingOccurrencesOfString:@"\n" withString:@" "]]; };
        if ([u getResourceValue:&kind forKey:NSURLLocalizedTypeDescriptionKey error:NULL]) add(@"Kind", kind);
        if ([u getResourceValue:&d forKey:NSURLCreationDateKey error:NULL] && d) add(@"Created", [f stringFromDate:d]);
        if ([u getResourceValue:&d forKey:NSURLContentModificationDateKey error:NULL] && d) add(@"Modified", [f stringFromDate:d]);
        MDItemRef m = MDItemCreateWithURL(NULL, (__bridge CFURLRef)u);
        if (m) {
            NSDate *used = CFBridgingRelease(MDItemCopyAttribute(m, kMDItemLastUsedDate));
            if ([used isKindOfClass:NSDate.class]) add(@"Last opened", [f stringFromDate:used]);
            NSArray *from = CFBridgingRelease(MDItemCopyAttribute(m, kMDItemWhereFroms));
            if ([from isKindOfClass:NSArray.class] && from.count && [from[0] isKindOfClass:NSString.class]) add(@"Where from", from[0]);
            NSString *v = CFBridgingRelease(MDItemCopyAttribute(m, kMDItemVersion));
            if ([v isKindOfClass:NSString.class]) add(@"Version", v);
            CFRelease(m);
        }
        if (S_ISLNK(st.st_mode)) add(@"Link to", [NSFileManager.defaultManager destinationOfSymbolicLinkAtPath:path error:NULL]);
        struct passwd *w = getpwuid(st.st_uid); char mode[12]; strmode(st.st_mode, mode); mode[10] = 0;
        add(@"Owner", w ? @(w->pw_name) : nil);
        add(@"Permissions", @(mode));
        if ([u getResourceValue:&b forKey:NSURLIsUserImmutableKey error:NULL] && b.boolValue) add(@"Locked", @"Yes");
        return put(s, out, cap);
    }
}

// ---- what was opened lately, newest first, from Spotlight. 1 while it is looking.

static NSString *g_recent; static BOOL g_looking;
void vein_recents_ask(void) {
    if (g_looking) return;
    g_looking = YES;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSMutableString *s = [NSMutableString new];
        MDQueryRef q = MDQueryCreate(NULL, CFSTR("kMDItemLastUsedDate >= $time.today(-60)"), NULL, (__bridge CFArrayRef)@[ (__bridge NSString *)kMDItemLastUsedDate ]);
        if (q) {
            MDQuerySetSearchScope(q, (__bridge CFArrayRef)@[ (__bridge NSString *)kMDQueryScopeHome ], 0);
            MDQuerySetSortOptionFlagsForAttribute(q, kMDItemLastUsedDate, kMDQueryReverseSortOrderFlag);
            if (MDQueryExecute(q, kMDQuerySynchronous)) {
                CFIndex n = MDQueryGetResultCount(q);
                for (CFIndex i = 0, kept = 0; i < n && kept < 60; i++) {
                    MDItemRef one = (MDItemRef)MDQueryGetResultAtIndex(q, i);
                    NSArray *tree = CFBridgingRelease(MDItemCopyAttribute(one, kMDItemContentTypeTree));
                    if ([tree containsObject:@"com.apple.application"] || [tree containsObject:@"public.folder"]) continue;
                    NSString *at = CFBridgingRelease(MDItemCopyAttribute(one, kMDItemPath));
                    if ([at isKindOfClass:NSString.class]) { [s appendFormat:@"%@\n", at]; kept++; }
                }
            }
            CFRelease(q);
        }
        dispatch_async(dispatch_get_main_queue(), ^{ g_recent = s; g_looking = NO; });
    });
}
int32_t vein_recents(uint8_t *out, size_t cap, uint64_t *len) { @autoreleasepool { *len = g_looking ? 0 : put(g_recent ?: @"", out, cap); return g_looking; } }

// ---- what is shared through iCloud: by you or with you. macOS asks the person first whether Vein may look there.

static NSString *g_shared; static BOOL g_sharing, g_barred;
void vein_shared_ask(void) {
    if (g_sharing) return;
    g_sharing = YES;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSMutableString *s = [NSMutableString new];
        NSURL *top = [NSURL fileURLWithPath:[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Mobile Documents/com~apple~CloudDocs"] isDirectory:YES];
        NSArray *keys = @[ NSURLUbiquitousItemIsSharedKey, NSURLIsDirectoryKey ];
        NSDirectoryEnumerator *all = [NSFileManager.defaultManager enumeratorAtURL:top includingPropertiesForKeys:keys options:NSDirectoryEnumerationSkipsHiddenFiles | NSDirectoryEnumerationSkipsPackageDescendants errorHandler:^BOOL(NSURL *u, NSError *e) { (void)u; (void)e; return YES; }];
        // Only names and marks are read, so nothing is fetched from iCloud. A very large drive is not read to its end.
        NSUInteger seen = 0, kept = 0;
        BOOL barred = ![NSFileManager.defaultManager contentsOfDirectoryAtPath:top.path error:NULL];
        for (NSURL *u in all) { @autoreleasepool {
            if (++seen > 50000 || kept == 200) break;
            NSNumber *yes = nil;
            if (![u getResourceValue:&yes forKey:NSURLUbiquitousItemIsSharedKey error:NULL] || !yes.boolValue) continue;
            if (![u.path containsString:@"\n"]) { [s appendFormat:@"%@\n", u.path]; kept++; }
            [all skipDescendants]; // what is in a shared folder is shared with it
        } }
        dispatch_async(dispatch_get_main_queue(), ^{ g_shared = s; g_barred = barred; g_sharing = NO; });
    });
}
int32_t vein_shared(uint8_t *out, size_t cap, uint64_t *len) { @autoreleasepool { *len = g_sharing ? 0 : put(g_shared ?: @"", out, cap); return g_sharing ? 1 : g_barred ? 2 : 0; } }

// ---- other apps for a file, this one left out

static NSString *g_picked; // "file\napp", from the box below

static BOOL is_self(NSURL *app) {
    NSString *id = [NSBundle bundleWithURL:app].bundleIdentifier, *me = NSBundle.mainBundle.bundleIdentifier;
    return [id isEqualToString:@"app.vein.viewer"] || (me && [id isEqualToString:me]);
}

uint64_t vein_openers(const uint8_t *p, size_t n, uint8_t *out, size_t cap) {
    @autoreleasepool {
        NSString *path = text(p, n);
        if (!path.length) return 0;
        NSURL *file = [NSURL fileURLWithPath:path], *first = [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:file];
        NSMutableArray<NSURL *> *all = [NSMutableArray new];
        if (first) [all addObject:first];
        [all addObjectsFromArray:[NSWorkspace.sharedWorkspace URLsForApplicationsToOpenURL:file]];
        NSMutableSet<NSString *> *seen = [NSMutableSet new];
        NSMutableString *s = [NSMutableString new];
        for (NSURL *app in all) {
            NSString *id = [NSBundle bundleWithURL:app].bundleIdentifier ?: app.path;
            NSString *name = [NSFileManager.defaultManager displayNameAtPath:app.path];
            if (is_self(app) || [seen containsObject:id] || [app.path containsString:@"\t"] || [app.path containsString:@"\n"]) continue;
            [seen addObject:id];
            if ([name.pathExtension isEqualToString:@"app"]) name = name.stringByDeletingPathExtension;
            [s appendFormat:@"%@\t%@\t%@\n", app.path, name, app.path];
            if (seen.count == 24) break;
        }
        return put(s, out, cap);
    }
}

int32_t vein_open_in(const uint8_t *p, size_t n, const uint8_t *app, size_t m) {
    @autoreleasepool {
        NSString *path = text(p, n), *to = text(app, m);
        if (!path.length || !to.length || ![NSFileManager.defaultManager fileExistsAtPath:to]) return 0;
        [NSWorkspace.sharedWorkspace openURLs:@[ [NSURL fileURLWithPath:path] ] withApplicationAtURL:[NSURL fileURLWithPath:to] configuration:[NSWorkspaceOpenConfiguration configuration] completionHandler:nil];
        return 1;
    }
}

// The person points at any app; the file opens in it, and Vein hears which one it was.
void vein_opener_ask(const uint8_t *p, size_t n) {
    @autoreleasepool {
        NSString *path = text(p, n);
        if (!path.length) return;
        NSOpenPanel *box = [NSOpenPanel openPanel];
        box.directoryURL = [NSURL fileURLWithPath:@"/Applications"];
        box.allowedContentTypes = @[ [UTType typeWithIdentifier:@"com.apple.application-bundle"] ];
        box.message = [NSString stringWithFormat:@"Choose an app for %@", path.lastPathComponent];
        [box beginWithCompletionHandler:^(NSModalResponse r) {
            if (r != NSModalResponseOK || !box.URL) return;
            NSData *a = [path dataUsingEncoding:NSUTF8StringEncoding], *b = [box.URL.path dataUsingEncoding:NSUTF8StringEncoding];
            if (vein_open_in(a.bytes, a.length, b.bytes, b.length)) g_picked = [NSString stringWithFormat:@"%@\n%@", path, box.URL.path];
        }];
    }
}
uint64_t vein_opener_asked(uint8_t *out, size_t cap) {
    if (!g_picked) return 0;
    uint64_t n = put(g_picked, out, cap);
    g_picked = nil;
    return n;
}
