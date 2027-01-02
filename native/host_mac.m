// macOS pieces: known folders, the bin, the file clipboard, and "sessions".
//
// A session fills a pane with something macOS draws. Here that is an ordinary view laid over Vein's
// own drawing in the same window. Another program's window cannot be put inside ours on macOS, so a
// program is opened beside Vein and the pane says so.
#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
#import <Quartz/Quartz.h>
#import <QuickLookThumbnailing/QuickLookThumbnailing.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import "web_mac.h"
#import "mkv.h"
#import "player.h"
#import <VideoToolbox/VideoToolbox.h>
#import <Security/Security.h>
#include <sys/mount.h>
#include <sys/sysctl.h>
#include <dlfcn.h>
#include <stdio.h>
#include <mach-o/dyld.h>
#include <mach/mach.h>
#include <signal.h>
#include <stdint.h>
#include <sys/attr.h>
#include <sys/stat.h>
#include <sys/xattr.h>

void *blood_mac_nswindow(uint64_t host);
void vein_give_ready(NSWindow *w); // give_mac.m

enum { MEDIA = 1, PREVIEW = 2, APP = 3, WEB = 4 };
enum { NONE = 0, LOADING = 1, PLAYING = 2, PAUSED = 3, FAILED = 4, OUTSIDE = 5, ENDED = 6 };

static dispatch_queue_t mkv_queue(void) {
    static dispatch_queue_t q; static dispatch_once_t once;
    dispatch_once(&once, ^{ q = dispatch_queue_create("vein.mkv", DISPATCH_QUEUE_SERIAL); });
    return q;
}

// Film pixels. Clicking one plays or pauses, and never takes the keyboard from Vein.
@interface VeinFilm : NSView
@property(nonatomic, weak) AVPlayer *player;
@property(nonatomic, weak) WKWebView *web;
@property(nonatomic) void *own;
@end
@implementation VeinFilm
- (NSView *)hitTest:(NSPoint)p { return [super hitTest:p] ? self : nil; }
- (BOOL)acceptsFirstMouse:(NSEvent *)e { (void)e; return YES; }
- (void)mouseDown:(NSEvent *)e {
    (void)e;
    if (self.web) { [self.web evaluateJavaScript:@"(()=>{const v=document.querySelector('video,audio');if(v){if(v.paused)v.play();else v.pause()}})();0" completionHandler:nil]; return; }
    if (self.own) { uint64_t at, len; int32_t film; vein_player()->order(self.own, vein_player()->state(self.own, &at, &len, &film) == PLAYING ? 2 : 1, 0); return; }
    if (self.player.rate != 0) [self.player pause]; else [self.player play];
}
@end

// Serves a Matroska film as the MP4 it would be: an index made by mkv.c, then the film's own bytes.
@interface VeinMkv : NSObject <AVAssetResourceLoaderDelegate>
@property(strong) NSData *head;
@property(strong) NSFileHandle *file;
@property uint64_t size;
@end
@implementation VeinMkv
- (BOOL)resourceLoader:(AVAssetResourceLoader *)l shouldWaitForLoadingOfRequestedResource:(AVAssetResourceLoadingRequest *)r {
    (void)l;
    uint64_t all = self.head.length + self.size;
    r.contentInformationRequest.contentType = UTTypeMPEG4Movie.identifier;
    r.contentInformationRequest.contentLength = (long long)all;
    r.contentInformationRequest.byteRangeAccessSupported = YES;
    AVAssetResourceLoadingDataRequest *d = r.dataRequest;
    if (!d) { [r finishLoading]; return YES; }
    uint64_t at = (uint64_t)d.currentOffset, end = d.requestsAllDataToEndOfResource ? all : (uint64_t)d.requestedOffset + (uint64_t)d.requestedLength;
    if (end > all) end = all;
    [self give:r from:at to:end];
    return YES;
}
// A piece at a time, so that a jump elsewhere in the film is not kept waiting behind this.
- (void)give:(AVAssetResourceLoadingRequest *)r from:(uint64_t)at to:(uint64_t)end {
    @autoreleasepool {
        if (r.cancelled) return;
        if (at >= end) { [r finishLoading]; return; }
        uint64_t head = self.head.length, n = MIN(end - at, (uint64_t)1 << 20);
        NSData *d = nil;
        if (at < head) d = [self.head subdataWithRange:NSMakeRange((NSUInteger)at, (NSUInteger)MIN(n, head - at))];
        else if ([self.file seekToOffset:at - head error:nil]) d = [self.file readDataUpToLength:(NSUInteger)n error:nil];
        if (!d.length) { [r finishLoadingWithError:[NSError errorWithDomain:NSCocoaErrorDomain code:NSFileReadUnknownError userInfo:nil]]; return; }
        [r.dataRequest respondWithData:d];
        uint64_t next = at + d.length;
        dispatch_async(mkv_queue(), ^{ [self give:r from:next to:end]; });
    }
}
@end

@interface VeinSession : NSObject
@property uint64_t ident;
@property uint32_t kind;
@property int state;
@property NSRect at;               // in Vein's points, from the top left
@property BOOL shown, placed, film, ended;
@property(strong) NSView *view;
@property(strong) AVPlayer *player;
@property(strong) CALayer *layer;
@property void *own;               // Vein's own player, for what the Mac's cannot play
@property(strong) id endWatch;
@property(strong) VeinPage *page;
@property(strong) NSURL *url;
@property(strong) VeinMkv *mkv;    // the loader keeps only a weak hold of it
@property(strong) WKWebView *web;  // plays what the Mac's own player will not
@property BOOL asking;
@property int tries;
@property uint64_t webAt, webLen;
@property float volume;
@property(strong) NSDate *since;
@end
@implementation VeinSession
@end

static NSWindow *g_main;
static NSMutableDictionary<NSNumber *, VeinSession *> *g_all;

static NSString *text(const uint8_t *p, size_t n) { return [[NSString alloc] initWithBytes:p length:n encoding:NSUTF8StringEncoding]; }
static NSURL *url_of(const uint8_t *p, size_t n) { NSString *s = text(p, n); return s.length ? [NSURL fileURLWithPath:s] : nil; }
static VeinSession *find(uint64_t id) { return g_all[@(id)]; }

int32_t vein_ready(uint64_t host) {
    @autoreleasepool {
        signal(SIGPIPE, SIG_IGN);   // a helper that ends mid-sentence must not end Vein
        g_all = [NSMutableDictionary new];
        g_main = (__bridge NSWindow *)blood_mac_nswindow(host);
        // Command+W closes a pane here. The menu's own Command+W would end Vein, so that one takes Shift too, as in browsers.
        for (NSMenuItem *m in NSApp.mainMenu.itemArray) for (NSMenuItem *i in m.submenu.itemArray)
            if (i.action == @selector(performClose:)) i.keyEquivalent = @"W"; // a capital stands for Shift
        vein_give_ready(g_main);
        return g_main != nil;
    }
}

// ---- folders, bin, clipboard

// What a Mac with this model number looks like.
static BOOL is_laptop(void) {
    char model[128] = ""; size_t n = sizeof model - 1;
    if (sysctlbyname("hw.model", model, &n, NULL, 0)) return NO;
    if (!strncmp(model, "MacBook", 7)) return YES;
    UTType *t = [UTType typeWithTag:@(model) tagClass:@"com.apple.device-model-code" conformingToType:nil], *lap = [UTType typeWithIdentifier:@"com.apple.mac.laptop"];
    return t && lap && [t conformsToType:lap];
}

// The kept list of what is mounted, so a network disk that does not answer holds nothing up.
uint64_t vein_disks(void) {
    int n = getfsstat(NULL, 0, MNT_NOWAIT);
    if (n <= 0) return 0;
    struct statfs *all = calloc((size_t)n + 4, sizeof *all);
    if (!all) return 0;
    n = getfsstat(all, (n + 4) * (int)sizeof *all, MNT_NOWAIT);
    uint64_t sum = 1469598103934665603u;
    for (int i = 0; i < n; i++) for (const char *c = all[i].f_mntonname; ; c++) { sum = (sum ^ (unsigned char)*c) * 1099511628211u; if (!*c) break; }
    free(all);
    return sum;
}

static _Atomic int g_out; // what vein_ejected says
void vein_eject(const uint8_t *p, size_t n) { @autoreleasepool {
    NSURL *u = url_of(p, n);
    if (g_out == 1) return;
    if (!u) { g_out = 3; return; }
    g_out = 1;
    [NSFileManager.defaultManager unmountVolumeAtURL:u options:NSFileManagerUnmountAllPartitionsAndEjectDisk | NSFileManagerUnmountWithoutUI completionHandler:^(NSError *e) {
        g_out = e ? 3 : 2;
    }];
} }
int32_t vein_ejected(void) { int was = g_out; if (was != 1) g_out = 0; return was; }

// A name that fits the lines Vein reads.
static NSString *tame(NSString *s) { return [[s stringByReplacingOccurrencesOfString:@"|" withString:@" "] stringByReplacingOccurrencesOfString:@"\n" withString:@" "]; }

uint64_t vein_places(uint8_t *out, size_t cap) {
    @autoreleasepool {
        NSString *home = NSHomeDirectory();
        NSFileManager *fm = NSFileManager.defaultManager;
        NSMutableString *s = [NSMutableString stringWithFormat:@"house|Home|%@\nfolder|Applications|/Applications|apps\n", home];
        for (NSString *leaf in @[ @"Desktop", @"Documents", @"Downloads", @"Pictures", @"Music", @"Movies" ]) [s appendFormat:@"folder|%@|%@/%@|%@\n", leaf, home, leaf, leaf.lowercaseString];
        NSString *cloud = [home stringByAppendingPathComponent:@"Library/Mobile Documents/com~apple~CloudDocs"];
        if ([fm fileExistsAtPath:cloud]) [s appendFormat:@"folder|iCloud Drive|%@|cloud\n", cloud];
        // Dropbox, Google Drive, OneDrive and the like: "GoogleDrive-name@example.com". The account shows only where it tells two apart.
        NSString *others = [home stringByAppendingPathComponent:@"Library/CloudStorage"];
        NSArray<NSString *> *all = [[fm contentsOfDirectoryAtPath:others error:NULL] sortedArrayUsingSelector:@selector(compare:)];
        NSCountedSet *firms = [NSCountedSet new];
        for (NSString *one in all) [firms addObject:[one componentsSeparatedByString:@"-"][0]];
        for (NSString *one in all) {
            if ([one hasPrefix:@"."] || [one containsString:@"|"] || [one containsString:@"\n"]) continue;
            NSString *firm = [one componentsSeparatedByString:@"-"][0], *name = [firm isEqual:@"GoogleDrive"] ? @"Google Drive" : firm;
            if ([firms countForObject:firm] > 1 && one.length > firm.length + 1) name = [NSString stringWithFormat:@"%@ %@", name, [one substringFromIndex:firm.length + 1]];
            [s appendFormat:@"folder|%@|%@/%@|cloud\n", name, others, one];
        }
        // A test run keeps its settings apart from the person's own.
        const char *apart = getenv("VEIN_HOME");
        [s appendFormat:@"trash|Trash|%@/.Trash\n", home];
        [s appendFormat:@"config|config|%@/settings.txt\n", apart && *apart ? @(apart) : [home stringByAppendingPathComponent:@"Library/Application Support/Vein"]];
        [s appendFormat:@"drive|%@|/Volumes|%@\n", tame(NSHost.currentHost.localizedName ?: @"This Mac"), is_laptop() ? @"laptop" : @"computer"];
        NSArray *keys = @[ NSURLVolumeNameKey, NSURLVolumeIsInternalKey, NSURLVolumeIsEjectableKey, NSURLVolumeIsRemovableKey, NSURLVolumeIsLocalKey, NSURLVolumeIsRootFileSystemKey ];
        for (NSURL *u in [fm mountedVolumeURLsIncludingResourceValuesForKeys:keys options:NSVolumeEnumerationSkipHiddenVolumes]) {
            NSDictionary *v = [u resourceValuesForKeys:keys error:NULL];
            if ([u.path containsString:@"|"] || [u.path containsString:@"\n"]) continue;
            NSNumber *local = v[NSURLVolumeIsLocalKey], *inside = v[NSURLVolumeIsInternalKey];
            BOOL far = local && !local.boolValue, root = [v[NSURLVolumeIsRootFileSystemKey] boolValue];
            BOOL loose = !root && (far || [v[NSURLVolumeIsEjectableKey] boolValue] || [v[NSURLVolumeIsRemovableKey] boolValue] || (inside && !inside.boolValue));
            struct statfs f; BOOL disc = !far && !statfs(u.fileSystemRepresentation, &f) && (!strcmp(f.f_fstypename, "cd9660") || !strcmp(f.f_fstypename, "udf"));
            [s appendFormat:@"drive|%@|%@|%@%@\n", tame(v[NSURLVolumeNameKey] ?: u.lastPathComponent), u.path, far ? @"net" : disc ? @"disc" : loose ? @"usb" : @"disk", loose ? @"|out" : @""];
        }
        NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding];
        if (d.length > cap) return 0;
        memcpy(out, d.bytes, d.length);
        return d.length;
    }
}

int32_t vein_trash(const uint8_t *p, size_t n, uint8_t *out, size_t cap, uint64_t *len) {
    @autoreleasepool {
        NSURL *u = url_of(p, n), *at = nil; NSError *why = nil; *len = 0;
        if (!u || ![NSFileManager.defaultManager trashItemAtURL:u resultingItemURL:&at error:&why]) {
            // The same answer comes from a disk without a Trash and from one nothing can be deleted on.
            NSNumber *locked = nil; [u getResourceValue:&locked forKey:NSURLVolumeIsReadOnlyKey error:NULL];
            return why.code == NSFeatureUnsupportedError && !locked.boolValue ? 2 : 0;
        }
        const char *s = at.fileSystemRepresentation; size_t k = s ? strlen(s) : 0;
        if (k && k <= cap) { memcpy(out, s, k); *len = k; }
        return 1;
    }
}
int32_t vein_untrash(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_open(const uint8_t *p, size_t n) { @autoreleasepool {
    // An address goes to the browser; anything else is a path.
    NSString *t = text(p, n); NSURL *u = [t hasPrefix:@"http://"] || [t hasPrefix:@"https://"] ? [NSURL URLWithString:t] : url_of(p, n);
    return u && [NSWorkspace.sharedWorkspace openURL:u]; } }
int32_t vein_reveal(const uint8_t *p, size_t n) {
    @autoreleasepool { NSURL *u = url_of(p, n); if (!u) return 0; [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[ u ]]; return 1; }
}
int32_t vein_properties(const uint8_t *p, size_t n) { return vein_reveal(p, n); }
// What Finder calls Date Added. A disk that does not keep it (exFAT, many shared folders) says when the file was made.
int64_t vein_added(const uint8_t *p, size_t n) {
    char path[4096];
    if (n >= sizeof path) return 0;
    memcpy(path, p, n); path[n] = 0;
    struct attrlist want = { .bitmapcount = ATTR_BIT_MAP_COUNT, .commonattr = ATTR_CMN_RETURNED_ATTRS | ATTR_CMN_CRTIME | ATTR_CMN_ADDEDTIME };
    // The system packs what it has in this order and leaves out what it has not.
    struct __attribute__((packed, aligned(4))) { uint32_t size; attribute_set_t has; struct timespec t[2]; } got;
    memset(&got, 0, sizeof got);
    if (getattrlist(path, &want, &got, sizeof got, FSOPT_NOFOLLOW)) return 0;
    int made = (got.has.commonattr & ATTR_CMN_CRTIME) != 0, came = (got.has.commonattr & ATTR_CMN_ADDEDTIME) != 0;
    struct timespec t = came ? got.t[made] : got.t[0];
    if (came && t.tv_sec <= 0 && made) t = got.t[0];
    return (came || made) && t.tv_sec > 0 ? (int64_t)t.tv_sec * 1000000000 + t.tv_nsec : 0;
}
// Kept in the cloud only: reading it would start a download.
int32_t vein_is_away(const uint8_t *p, size_t n) {
    @autoreleasepool { struct stat s; NSString *t = text(p, n); return t.length && lstat(t.fileSystemRepresentation, &s) == 0 && (s.st_flags & 0x40000000u /* SF_DATALESS */) != 0; }
}

static NSPasteboardType const CUT = @"com.vein.cut";
int32_t vein_clip_put(const uint8_t *p, size_t n, uint32_t cut) {
    @autoreleasepool {
        NSPasteboard *b = NSPasteboard.generalPasteboard;
        [b clearContents];
        if (!n) return 1;
        NSMutableArray<NSPasteboardItem *> *all = [NSMutableArray new];
        for (NSString *line in [text(p, n) componentsSeparatedByString:@"\n"]) {
            if (!line.length) continue;
            NSPasteboardItem *i = [NSPasteboardItem new];
            [i setString:[NSURL fileURLWithPath:line].absoluteString forType:NSPasteboardTypeFileURL];
            if (cut) [i setString:@"1" forType:CUT];
            [all addObject:i];
        }
        return [b writeObjects:all];
    }
}
int32_t vein_clip_open(const uint8_t *p, size_t n, const uint8_t *t, size_t m) {
    @autoreleasepool {
        NSPasteboard *b = NSPasteboard.generalPasteboard;
        NSMutableArray<NSPasteboardItem *> *all = [NSMutableArray new];
        for (NSString *line in [text(p, n) componentsSeparatedByString:@"\n"]) {
            if (!line.length) continue;
            NSPasteboardItem *i = [NSPasteboardItem new];
            [i setString:[NSURL fileURLWithPath:line].absoluteString forType:NSPasteboardTypeFileURL];
            // The first carries the whole list, so a text gets it once.
            if (!all.count) [i setString:text(t, m) forType:NSPasteboardTypeString];
            [all addObject:i];
        }
        [b clearContents];
        return all.count && [b writeObjects:all];
    }
}
uint64_t vein_clip_get(uint8_t *out, size_t cap, uint32_t *cut) {
    @autoreleasepool {
        NSPasteboard *b = NSPasteboard.generalPasteboard;
        *cut = [b.pasteboardItems.firstObject stringForType:CUT] != nil;
        NSMutableArray<NSString *> *all = [NSMutableArray new];
        for (NSURL *u in [b readObjectsForClasses:@[ NSURL.class ] options:@{ NSPasteboardURLReadingFileURLsOnlyKey : @YES }]) if (u.path) [all addObject:u.path];
        NSData *d = [[all componentsJoinedByString:@"\n"] dataUsingEncoding:NSUTF8StringEncoding];
        if (d.length > cap) return 0;
        memcpy(out, d.bytes, d.length);
        return d.length;
    }
}

// ---- sessions

// The window's first view is only its background. Vein draws in the first one that takes keys.
void vein_mac_keys_home(NSWindow *w) {
    for (NSView *v in w.contentView.subviews) if (v.acceptsFirstResponder) { [w makeFirstResponder:v]; return; }
}

static void arrange(VeinSession *s) {
    if (!s.placed || !s.view) return;
    NSView *root = g_main.contentView;
    NSRect r = s.at;
    if (!root.isFlipped) r.origin.y = root.bounds.size.height - r.origin.y - r.size.height;
    BOOL show = s.shown && (s.kind != MEDIA || s.film) && !(s.page && s.page.state == FAILED);
    if (!NSEqualRects(s.view.frame, r)) {
        s.view.frame = r;
        [CATransaction begin]; [CATransaction setDisableActions:YES]; s.layer.frame = s.view.bounds; [CATransaction commit];
    }
    // The keyboard goes back to Vein when the view that has it hides.
    if (!show && [g_main.firstResponder isKindOfClass:NSView.class] && [(NSView *)g_main.firstResponder isDescendantOf:s.view]) vein_mac_keys_home(g_main);
    s.view.hidden = !show;
}

static void play_asset(VeinSession *s, AVAsset *a) {
    s.player = [AVPlayer playerWithPlayerItem:[AVPlayerItem playerItemWithAsset:a]];
    s.player.volume = s.volume;
    s.player.actionAtItemEnd = AVPlayerActionAtItemEndPause;
    VeinFilm *v = [[VeinFilm alloc] initWithFrame:NSMakeRect(0, 0, 10, 10)];
    v.wantsLayer = YES; v.layer.backgroundColor = NSColor.blackColor.CGColor; v.player = s.player;
    s.layer = [AVPlayerLayer playerLayerWithPlayer:s.player];
    [v.layer addSublayer:s.layer];
    [s.view removeFromSuperview];
    s.view = v; v.hidden = YES; [g_main.contentView addSubview:v];
    __weak VeinSession *w = s;
    s.endWatch = [NSNotificationCenter.defaultCenter addObserverForName:AVPlayerItemDidPlayToEndTimeNotification object:s.player.currentItem queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n) { (void)n; w.ended = YES; }];
    [s.player play];
    arrange(s);
}

// WebKit plays WebM and Ogg. It is given the one file and runs nothing that a file brings along.
static void open_in_web(VeinSession *s) {
    s.tries = 2; s.since = [NSDate date]; s.player = nil; s.layer = nil; s.mkv = nil; s.state = LOADING; s.film = NO;
    NSString *ext = s.url.pathExtension.lowercaseString;
    if (![@[@"webm", @"ogg", @"oga", @"ogv", @"opus", @"spx", @"mka", @"mkv"] containsObject:ext]) { s.state = FAILED; return; }
    WKWebViewConfiguration *c = [WKWebViewConfiguration new];
    c.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    c.defaultWebpagePreferences.allowsContentJavaScript = NO;
    VeinFilm *v = [[VeinFilm alloc] initWithFrame:NSMakeRect(0, 0, 10, 10)];
    v.wantsLayer = YES; v.layer.backgroundColor = NSColor.blackColor.CGColor;
    s.web = [[WKWebView alloc] initWithFrame:v.bounds configuration:c];
    s.web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    v.web = s.web; [v addSubview:s.web];
    [s.view removeFromSuperview];
    s.view = v; v.hidden = YES; [g_main.contentView addSubview:v];
    [s.web loadFileURL:s.url allowingReadAccessToURL:s.url];
    arrange(s);
}

// What the Mac's own player will not take: Vein's player first, and WebKit if that fails too.
static void open_otherwise(VeinSession *s) {
    const Player *p = vein_player();
    BOOL still = s.state == PAUSED;
    [s.player pause];
    if (s.endWatch) { [NSNotificationCenter.defaultCenter removeObserver:s.endWatch]; s.endWatch = nil; }
    VeinFilm *v = [[VeinFilm alloc] initWithFrame:NSMakeRect(0, 0, 10, 10)];
    v.wantsLayer = YES; v.layer.backgroundColor = NSColor.blackColor.CGColor;
    CALayer *l = [CALayer layer];
    l.contentsGravity = kCAGravityResizeAspect; l.opaque = YES;
    s.own = p ? p->open(s.url.fileSystemRepresentation, (__bridge void *)l) : NULL;
    if (!s.own) { open_in_web(s); return; }
    s.player = nil; s.mkv = nil; s.ended = NO; s.state = LOADING; s.film = NO;
    p->order(s.own, 4, (uint64_t)(s.volume * 1000));
    if (still) p->order(s.own, 2, 0);
    v.own = s.own; s.layer = l; [v.layer addSublayer:l];
    [s.view removeFromSuperview];
    s.view = v; v.hidden = YES; [g_main.contentView addSubview:v];
    arrange(s);
}

static void close_own(VeinSession *s) {
    if (!s.own) return;
    if ([s.view isKindOfClass:VeinFilm.class]) ((VeinFilm *)s.view).own = NULL;
    vein_player()->close(s.own); s.own = NULL;
}

static void open_as_mkv(VeinSession *s) {
    s.tries = 1; s.state = LOADING;
    __weak VeinSession *w = s;
    NSURL *u = s.url;
    dispatch_async(mkv_queue(), ^{
        size_t n = 0;
        uint8_t *b = vein_mkv_head(u.fileSystemRepresentation, &n);
        VeinMkv *m = nil;
        if (b) {
            m = [VeinMkv new];
            m.head = [NSData dataWithBytesNoCopy:b length:n freeWhenDone:YES];
            m.file = [NSFileHandle fileHandleForReadingFromURL:u error:nil];
            unsigned long long size = 0; [m.file seekToEndReturningOffset:&size error:nil]; m.size = size;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            VeinSession *s = w;
            if (!s || find(s.ident) != s) return;
            if (!m.size) { open_otherwise(s); return; }
            VTRegisterSupplementalVideoDecoderIfAvailable(kCMVideoCodecType_VP9);
            s.mkv = m;
            AVURLAsset *a = [AVURLAsset URLAssetWithURL:[NSURL URLWithString:@"vein-film://film/film.mp4"] options:nil];
            [a.resourceLoader setDelegate:m queue:mkv_queue()];
            play_asset(s, a);
        });
    });
}

static void open_media(VeinSession *s, NSURL *u) {
    s.url = u; s.volume = 1;
    uint8_t b[4] = { 0 };
    NSData *d = [[NSFileHandle fileHandleForReadingFromURL:u error:nil] readDataUpToLength:4 error:nil];
    if (d.length == 4) memcpy(b, d.bytes, 4);
    if (b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3) open_as_mkv(s);
    else play_asset(s, [AVURLAsset URLAssetWithURL:u options:nil]);
}

// Asks the page how the film is doing. The answer arrives a moment later and is kept until then.
static int web_state(VeinSession *s) {
    if (s.asking || s.state == FAILED) return s.state;
    s.asking = YES;
    __weak VeinSession *w = s;
    [s.web evaluateJavaScript:@"(()=>{const v=document.querySelector('video,audio');if(!v)return [0,0,0,0,0,0];if(v.controls)v.controls=false;return [v.error?2:v.readyState>0?1:0,v.currentTime,isFinite(v.duration)?v.duration:0,v.paused?1:0,v.ended?1:0,v.videoWidth||0]})()" completionHandler:^(id got, NSError *e) {
        VeinSession *s = w;
        if (!s) return;
        s.asking = NO;
        NSArray<NSNumber *> *a = [got isKindOfClass:NSArray.class] && [got count] == 6 ? got : nil;
        int how = a ? a[0].intValue : 0;
        (void)e;
        if (how == 2 || (how == 0 && -s.since.timeIntervalSinceNow > 15)) { s.state = FAILED; s.film = NO; arrange(s); return; }
        if (how == 0) return;
        s.webAt = (uint64_t)(MAX(a[1].doubleValue, 0) * 1000); s.webLen = (uint64_t)(MAX(a[2].doubleValue, 0) * 1000);
        BOOL film = a[5].intValue > 0;
        if (film != s.film) { s.film = film; arrange(s); }
        s.state = a[4].boolValue ? ENDED : a[3].boolValue ? PAUSED : PLAYING;
    }];
    return s.state;
}

static void open_preview(VeinSession *s, NSURL *u) {
    QLPreviewView *q = [[QLPreviewView alloc] initWithFrame:NSMakeRect(0, 0, 800, 600) style:QLPreviewViewStyleNormal];
    if (!q) { s.state = FAILED; return; }
    q.shouldCloseWithWindow = NO; q.autostarts = NO;
    q.previewItem = u;
    s.view = q; s.state = PLAYING;
}

static void open_app(VeinSession *s, NSURL *u) {
    __weak VeinSession *w = s;
    void (^done)(NSRunningApplication *, NSError *) = ^(NSRunningApplication *a, NSError *e) { (void)e; dispatch_async(dispatch_get_main_queue(), ^{ w.state = a ? OUTSIDE : FAILED; }); };
    NSWorkspaceOpenConfiguration *c = [NSWorkspaceOpenConfiguration configuration];
    if ([u.pathExtension.lowercaseString isEqualToString:@"app"]) [NSWorkspace.sharedWorkspace openApplicationAtURL:u configuration:c completionHandler:done];
    else [NSWorkspace.sharedWorkspace openURL:u configuration:c completionHandler:done];
}

void vein_session_close(uint64_t id) {
    @autoreleasepool {
        VeinSession *s = find(id);
        if (!s) return;
        [s.player pause];
        close_own(s);
        [s.web stopLoading]; [s.web loadHTMLString:@"" baseURL:nil];
        if (s.endWatch) [NSNotificationCenter.defaultCenter removeObserver:s.endWatch];
        if ([s.view isKindOfClass:QLPreviewView.class]) [(QLPreviewView *)s.view close];
        s.shown = NO; arrange(s);
        [s.page close];
        [s.view removeFromSuperview];
        [g_all removeObjectForKey:@(id)];
    }
}

int32_t vein_session_open(uint64_t id, uint32_t kind, const uint8_t *p, size_t n) {
    @autoreleasepool {
        vein_session_close(id);
        NSURL *u = kind == WEB ? nil : url_of(p, n);
        if (!g_main || (kind != WEB && !u)) return 0;
        VeinSession *s = [VeinSession new];
        s.ident = id; s.kind = kind; s.state = LOADING;
        g_all[@(id)] = s;
        if (kind == WEB) { s.page = [[VeinPage alloc] initWithPane:id address:text(p, n) ?: @""]; s.view = s.page.view; }
        else if (kind == MEDIA) open_media(s, u); else if (kind == PREVIEW) open_preview(s, u); else open_app(s, u);
        if (s.view && !s.view.superview) { s.view.hidden = YES; [g_main.contentView addSubview:s.view]; }
        return 1;
    }
}

void vein_session_place(uint64_t id, float x, float y, float w, float h, uint32_t shown) {
    @autoreleasepool {
        VeinSession *s = find(id);
        if (!s) return;
        if (shown || !s.placed) s.at = NSMakeRect(x, y, w < 1 ? 1 : w, h < 1 ? 1 : h);
        s.shown = shown != 0; s.placed = YES;
        arrange(s);
    }
}

static uint64_t ms_of(CMTime t) { double v = CMTIME_IS_NUMERIC(t) ? CMTimeGetSeconds(t) : 0; return v > 0 ? (uint64_t)(v * 1000) : 0; }

int32_t vein_session_state(uint64_t id, uint64_t *at, uint64_t *len) {
    @autoreleasepool {
        *at = 0; *len = 0;
        VeinSession *s = find(id);
        if (!s) return NONE;
        if (s.page) { s.state = s.page.state; if (s.view.hidden != (!s.shown || s.state == FAILED)) arrange(s); return s.state; }
        if (s.web) { int now = web_state(s); *at = s.webAt; *len = s.webLen; return now; }
        if (s.own) {
            int32_t film = 0;
            int now = vein_player()->state(s.own, at, len, &film);
            if (now == FAILED) { close_own(s); *at = *len = 0; open_in_web(s); return s.state; }
            if ((film != 0) != s.film) { s.film = film != 0; arrange(s); }
            return s.state = now;
        }
        if (!s.player) return s.state;
        AVPlayerItem *i = s.player.currentItem;
        if (i.status == AVPlayerItemStatusFailed) { open_otherwise(s); return s.state; }
        if (i.status == AVPlayerItemStatusUnknown) return s.state;
        BOOL film = i.presentationSize.width > 0;
        // Sound without its picture is half a film.
        if (!film && !s.mkv && CMTimeGetSeconds(s.player.currentTime) > 0.5 && vein_is_film(s.url.fileSystemRepresentation) && vein_player()) { open_otherwise(s); return s.state; }
        if (film != s.film) { s.film = film; arrange(s); }
        *len = ms_of(i.duration); *at = s.ended ? *len : ms_of(s.player.currentTime);
        return s.state = s.ended ? ENDED : s.player.rate != 0 ? PLAYING : PAUSED;
    }
}

void vein_session_command(uint64_t id, uint32_t what, uint64_t value) {
    @autoreleasepool {
        VeinSession *s = find(id);
        if (s.page) { [s.page command:what]; return; }
        if (what == 4) s.volume = (float)value / 1000.0f;
        if (s.web) {
            NSString *js = what == 1 ? @"v.play()" : what == 2 ? @"v.pause()" : what == 3 ? [NSString stringWithFormat:@"v.currentTime=%f", (double)value / 1000] : what == 4 ? [NSString stringWithFormat:@"v.volume=%f", (double)MIN(value, 1000) / 1000] : nil;
            if (js) [s.web evaluateJavaScript:[NSString stringWithFormat:@"(()=>{const v=document.querySelector('video,audio');if(v){%@}})();0", js] completionHandler:nil];
            return;
        }
        if (s.own) { vein_player()->order(s.own, what, value); return; }
        if (!s.player) return;
        if (what == 1) { if (s.ended) { s.ended = NO; [s.player seekToTime:kCMTimeZero]; } [s.player play]; }
        else if (what == 2) [s.player pause];
        else if (what == 3) { s.ended = NO; [s.player seekToTime:CMTimeMake((int64_t)value, 1000) toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero]; }
        else if (what == 4) s.player.volume = (float)value / 1000.0f;
    }
}

// WebKit stops drawing a page while other windows cover all of Vein, so the page is asked for its picture.
static CGImageRef with_pages(CGImageRef all) {
    if (g_main.occlusionState & NSWindowOcclusionStateVisible) return all;
    double k = CGImageGetWidth(all) / g_main.frame.size.width;
    for (VeinSession *s in g_all.allValues) {
        WKWebView *web = s.web ?: s.page ? (WKWebView *)s.view : nil;
        if (!web || s.view.hidden) continue;
        __block NSImage *got = nil;
        __block BOOL done = NO;
        [web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *i, NSError *e) { (void)e; got = i; done = YES; }];
        for (NSDate *end = [NSDate dateWithTimeIntervalSinceNow:2]; !done && end.timeIntervalSinceNow > 0;) [NSRunLoop.currentRunLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
        CGImageRef page = [got CGImageForProposedRect:NULL context:nil hints:nil];
        CGContextRef c = page ? CGBitmapContextCreate(NULL, CGImageGetWidth(all), CGImageGetHeight(all), 8, 0, CGImageGetColorSpace(all), (CGBitmapInfo)kCGImageAlphaPremultipliedLast) : NULL;
        if (!c) continue;
        NSRect r = [s.view convertRect:s.view.bounds toView:nil];
        CGContextDrawImage(c, CGRectMake(0, 0, CGImageGetWidth(all), CGImageGetHeight(all)), all);
        CGContextDrawImage(c, CGRectMake(r.origin.x * k, r.origin.y * k, r.size.width * k, r.size.height * k), page);
        CGImageRef both = CGBitmapContextCreateImage(c);
        CGContextRelease(c);
        if (both) { CGImageRelease(all); all = both; }
    }
    return all;
}

// The whole window as it looks, views over the panes included. Asking for one's own window needs no
// leave from the person. The call is looked up by name because newer SDKs no longer declare it.
int32_t vein_picture(const uint8_t *p, size_t n) {
    @autoreleasepool {
        CGImageRef (*shoot)(CGRect, uint32_t, uint32_t, uint32_t) = dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
        NSURL *to = url_of(p, n);
        if (!shoot || !to || !g_main) return 0;
        CGImageRef all = shoot(CGRectNull, 1u << 3 /* this window */, (uint32_t)g_main.windowNumber, 1u << 0 /* no shadow */);
        if (!all) return 0;
        all = with_pages(all);
        int32_t ok = 0;
        CGImageDestinationRef d = CGImageDestinationCreateWithURL((__bridge CFURLRef)to, (__bridge CFStringRef)UTTypePNG.identifier, 1, NULL);
        if (d) { CGImageDestinationAddImage(d, all, NULL); ok = CGImageDestinationFinalize(d); CFRelease(d); }
        CGImageRelease(all);
        return ok;
    }
}

// ---- for brain.c and agent.c

// The system's picture of a file, at most `side` points, as an image. Waits, so only for worker threads.
static CGImageRef thumb(const char *path, uint32_t side, int icon) {
    NSString *file = [NSFileManager.defaultManager stringWithFileSystemRepresentation:path length:strlen(path)];
    __block CGImageRef got = NULL;
    if (icon) {
        NSRect r = NSMakeRect(0, 0, side, side);
        got = CGImageRetain([[NSWorkspace.sharedWorkspace iconForFile:file] CGImageForProposedRect:&r context:nil hints:nil]);
        return got;
    }
    dispatch_semaphore_t wait = dispatch_semaphore_create(0);
    QLThumbnailGenerationRequest *q = [[QLThumbnailGenerationRequest alloc] initWithFileAtURL:[NSURL fileURLWithPath:file] size:CGSizeMake(side, side) scale:1 representationTypes:QLThumbnailGenerationRequestRepresentationTypeThumbnail];
    NSObject *gate = [NSObject new];
    __block BOOL late = NO;
    [QLThumbnailGenerator.sharedGenerator generateBestRepresentationForRequest:q completionHandler:^(QLThumbnailRepresentation *t, NSError *e) {
        (void)e;
        @synchronized(gate) { if (!late && t) got = CGImageRetain(t.CGImage); }
        dispatch_semaphore_signal(wait);
    }];
    if (dispatch_semaphore_wait(wait, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC))) [QLThumbnailGenerator.sharedGenerator cancelRequest:q];
    @synchronized(gate) { late = YES; }
    return got;
}

// side * side RGBA, centred, colours not multiplied by alpha.
uint8_t *vein_mac_small(const char *path, uint32_t side, int icon) {
    @autoreleasepool {
        CGImageRef i = thumb(path, side, icon);
        if (!i) return NULL;
        uint8_t *px = calloc((size_t)side * side, 4);
        CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGContextRef c = px ? CGBitmapContextCreate(px, side, side, 8, side * 4, rgb, (uint32_t)kCGImageAlphaPremultipliedLast | (uint32_t)kCGBitmapByteOrder32Big) : NULL;
        if (c) {
            double w = CGImageGetWidth(i), h = CGImageGetHeight(i), k = MIN(1.0, MIN(side / w, side / h));
            CGContextSetInterpolationQuality(c, kCGInterpolationHigh);
            CGContextDrawImage(c, CGRectMake((side - w * k) / 2, (side - h * k) / 2, w * k, h * k), i);
            CGContextRelease(c);
            for (size_t n = 0; n < (size_t)side * side * 4; n += 4) for (int j = 0; j < 3; j++) if (px[n + 3]) { int v = px[n + j] * 255 / px[n + 3]; px[n + j] = (uint8_t)(v > 255 ? 255 : v); }
        } else { free(px); px = NULL; }
        CGColorSpaceRelease(rgb); CGImageRelease(i);
        return px;
    }
}

// A still of a film or photo as a JPEG, for the search model.
uint8_t *vein_mac_still(const char *path, size_t *n) {
    @autoreleasepool {
        *n = 0;
        CGImageRef i = thumb(path, 768, 0);
        if (!i) return NULL;
        NSMutableData *d = [NSMutableData new];
        CGImageDestinationRef to = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)d, (__bridge CFStringRef)UTTypeJPEG.identifier, 1, NULL);
        BOOL ok = NO;
        if (to) { CGImageDestinationAddImage(to, i, NULL); ok = CGImageDestinationFinalize(to); CFRelease(to); }
        CGImageRelease(i);
        uint8_t *out = ok ? malloc(d.length) : NULL;
        if (out) { memcpy(out, d.bytes, d.length); *n = d.length; }
        return out;
    }
}

uint64_t vein_mac_free_memory(void) {
    vm_statistics64_data_t v; mach_msg_type_number_t n = HOST_VM_INFO64_COUNT; vm_size_t page = 0;
    host_page_size(mach_host_self(), &page);
    if (host_statistics64(mach_host_self(), HOST_VM_INFO64, (host_info64_t)&v, &n) != KERN_SUCCESS) return 0;
    return ((uint64_t)v.free_count + v.inactive_count + v.purgeable_count) * page >> 20;
}

int vein_mac_self(char *out, uint32_t cap) { return _NSGetExecutablePath(out, &cap) == 0; }

// ---- pages (web_mac.m)

uint64_t vein_web_info(uint64_t id, uint8_t *out, size_t cap) {
    @autoreleasepool {
        NSData *d = [find(id).page.info dataUsingEncoding:NSUTF8StringEncoding];
        if (!d || d.length > cap) return 0;
        memcpy(out, d.bytes, d.length);
        return d.length;
    }
}
void vein_web_go(uint64_t id, const uint8_t *p, size_t n) { @autoreleasepool { [find(id).page go:text(p, n) ?: @""]; } }
void vein_web_give(uint64_t id, const uint8_t *p, size_t n) { @autoreleasepool { [find(id).page give:text(p, n) ?: @""]; } }
void vein_web_ask(uint64_t id, const uint8_t *p, size_t n) {
    @autoreleasepool {
        NSDictionary *q = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:p length:n] options:0 error:NULL];
        if ([q isKindOfClass:NSDictionary.class]) [find(id).page ask:q];
    }
}
void vein_web_end(void) { @autoreleasepool { for (VeinSession *s in g_all.allValues) if (s.page) vein_session_close(s.ident); } }

int32_t vein_ask_find(uint64_t m, uint8_t *out, size_t cap, uint64_t *len) { (void)m; (void)out; (void)cap; *len = 0; return 0; }
void vein_ask_beside(void) {}
int32_t vein_ask_fill(const uint8_t *p, size_t n) { (void)p; (void)n; return 0; }
int32_t vein_folders(uint32_t what) { (void)what; return 0; }

// Browsers, mail and chat programs leave this mark on what they save. It stays after the first start.
// The new version is unpacked beside the settings, must carry the same signature as this one, and then
// changes places with it in one step. A copy signed only for this Mac never passes, so it stays as built.
void vein_renew_tidy(void) {}
static BOOL same_maker(NSURL *app) {
    SecCodeRef me = NULL; SecStaticCodeRef mine = NULL, other = NULL; SecRequirementRef must = NULL;
    BOOL ok = SecCodeCopySelf(kSecCSDefaultFlags, &me) == errSecSuccess
        && SecCodeCopyStaticCode(me, kSecCSDefaultFlags, &mine) == errSecSuccess
        && SecCodeCopyDesignatedRequirement(mine, kSecCSDefaultFlags, &must) == errSecSuccess
        && SecStaticCodeCreateWithPath((__bridge CFURLRef)app, kSecCSDefaultFlags, &other) == errSecSuccess
        && SecStaticCodeCheckValidity(other, kSecCSCheckAllArchitectures | kSecCSCheckNestedCode | kSecCSStrictValidate, must) == errSecSuccess;
    if (me) CFRelease(me);
    if (mine) CFRelease(mine);
    if (other) CFRelease(other);
    if (must) CFRelease(must);
    return ok;
}
int32_t vein_renew_put(const uint8_t *p, size_t n) {
    @autoreleasepool {
        NSString *zip = text(p, n), *app = NSBundle.mainBundle.bundlePath;
        if (!zip.length || ![app hasSuffix:@".app"] || [app containsString:@"/AppTranslocation/"]) return 0;
        NSFileManager *m = NSFileManager.defaultManager;
        NSString *dir = [zip.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"put"], *new = [dir stringByAppendingPathComponent:@"Vein.app"];
        [m removeItemAtPath:dir error:nil];
        NSTask *t = [NSTask new];
        t.executableURL = [NSURL fileURLWithPath:@"/usr/bin/ditto"]; t.arguments = @[@"-x", @"-k", zip, dir];
        if (![t launchAndReturnError:nil]) return 0;
        [t waitUntilExit];
        BOOL ok = t.terminationStatus == 0 && same_maker([NSURL fileURLWithPath:new])
            && renamex_np(new.fileSystemRepresentation, app.fileSystemRepresentation, RENAME_SWAP) == 0;
        [m removeItemAtPath:dir error:nil];
        return ok;
    }
}
int32_t vein_renew_can(void) {
    @autoreleasepool {
        NSString *app = NSBundle.mainBundle.bundlePath;
        if ([app containsString:@"/AppTranslocation/"]) return 2;
        NSFileManager *m = NSFileManager.defaultManager;
        return [app hasSuffix:@".app"] && [m isWritableFileAtPath:app] && [m isWritableFileAtPath:app.stringByDeletingLastPathComponent];
    }
}
void vein_renew_open(const uint8_t *p, size_t n) {
    @autoreleasepool {
        NSString *at = text(p, n);
        NSTask *t = [NSTask new];
        t.executableURL = [NSURL fileURLWithPath:@"/usr/bin/open"]; t.arguments = at.length ? @[@"-n", NSBundle.mainBundle.bundlePath, @"--args", at] : @[@"-n", NSBundle.mainBundle.bundlePath];
        [t launchAndReturnError:nil];
    }
}
void vein_carry_mark(const uint8_t *a, size_t n, const uint8_t *b, size_t m) {
    @autoreleasepool {
        NSString *from = text(a, n), *to = text(b, m); char v[4096];
        if (!from.length || !to.length) return;
        ssize_t k = getxattr(from.fileSystemRepresentation, "com.apple.quarantine", v, sizeof v, 0, 0);
        if (k > 0) setxattr(to.fileSystemRepresentation, "com.apple.quarantine", v, (size_t)k, 0, 0);
    }
}
int32_t vein_from_web(const uint8_t *p, size_t n) {
    @autoreleasepool { NSString *t = text(p, n); return t.length && getxattr(t.fileSystemRepresentation, "com.apple.quarantine", NULL, 0, 0, 0) > 0; }
}

int32_t vein_pdf_child(void) { return 2; }
