// Web pages on macOS, drawn by WebKit, the open-source engine that is part of the system.
//
// Chromium runs in a process of its own on Windows. macOS does not let one program put a view inside
// another's window, and WebKit already keeps pages in processes of their own behind an ordinary view.
// What a page asks of Vein goes out as the same lines the Windows half uses (web/veinweb.c).
#import "web_mac.h"
#import <QuartzCore/QuartzCore.h>
#include <stdlib.h>

@interface VeinPage () <WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate>
@property uint64_t ident;
@property(strong) VeinWeb *web;
@property(copy) NSString *want, *problem;
@property(copy) void (^files)(NSArray<NSURL *> *);
@property(strong) NSMutableDictionary<NSValue *, NSURL *> *saving;
@property BOOL failed, behind, agent, editor; // behind: the page before a failed address is still there
@end

static NSMutableArray<NSString *> *g_notes;
static NSMutableArray *g_popups; // real pop-up windows, which sign-in pages talk to

static void wake(void) {
    [NSApp postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0 context:nil subtype:0 data1:0 data2:0] atStart:NO];
}
static NSString *flat(NSString *s) { return [[s ?: @"" componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet] componentsJoinedByString:@" "]; }
static void note(char what, uint64_t pane, NSString *rest) {
    if (!g_notes) g_notes = [NSMutableArray new];
    if (g_notes.count < 5000) [g_notes addObject:[NSString stringWithFormat:@"%c %llu %@", what, (unsigned long long)pane, flat(rest)]];
    wake();
}

@implementation VeinWeb
- (BOOL)mine { NSResponder *r = self.window.firstResponder; return [r isKindOfClass:NSView.class] && [(NSView *)r isDescendantOf:self]; }
// Pages may ask for the keyboard whenever they like. Only a press on the page, Tab, or Vein itself gives it to them:
// a sheet that has just been drawn must not take the arrow keys from the list it was picked in.
static BOOL g_given;
static unsigned g_gifts; // how often Vein gave the keyboard to a page
static __weak VeinWeb *g_left;
static NSTimeInterval g_left_at;
// What was under the pointer when a button went down. A panel may open over that spot a moment later.
static __weak NSView *g_pressed;
static void watch_presses(void) {
    static id watch;
    if (!watch) watch = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown handler:^NSEvent *(NSEvent *e) {
        NSView *top = e.window.contentView;
        g_pressed = [top hitTest:top.superview ? [top.superview convertPoint:e.locationInWindow fromView:nil] : e.locationInWindow];
        return e;
    }];
}
static BOOL asked(NSView *v) {
    NSEvent *e = NSApp.currentEvent;
    // VoiceOver moves the keyboard in ways of its own.
    if (g_given || NSWorkspace.sharedWorkspace.voiceOverEnabled) return YES;
    if (!e || e.window != v.window || NSProcessInfo.processInfo.systemUptime - e.timestamp > 1.0) return NO;
    if (e.type == NSEventTypeLeftMouseDown || e.type == NSEventTypeLeftMouseUp || e.type == NSEventTypeRightMouseDown || e.type == NSEventTypeOtherMouseDown) return [g_pressed isDescendantOf:v];
    return e.type == NSEventTypeKeyDown && e.keyCode == 48 && !(e.modifierFlags & (NSEventModifierFlagControl | NSEventModifierFlagCommand));
}
- (void)viewDidMoveToWindow { [super viewDidMoveToWindow]; watch_presses(); }
- (BOOL)resignFirstResponder {
    BOOL ok = [super resignFirstResponder];
    if (ok) { g_left = self; g_left_at = NSProcessInfo.processInfo.systemUptime; }
    return ok;
}
- (BOOL)becomeFirstResponder {
    VeinWeb *had = g_left != self && NSProcessInfo.processInfo.systemUptime - g_left_at < 0.05 ? g_left : nil;
    BOOL ok = [super becomeFirstResponder];
    if (!ok || !self.page || self.page.agent) return ok;
    // A web page may still open with the cursor in its search box; this is about Vein's own page, which draws files.
    if (!self.page.editor || asked(self)) { note('i', self.page.ident, @""); return ok; }
    __weak VeinWeb *me = self;
    unsigned gifts = g_gifts;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!me.window || ![me mine] || gifts != g_gifts) return; // Vein gave it after all
        if (had.window == me.window) { g_given = YES; [me.window makeFirstResponder:had]; g_given = NO; } else vein_mac_keys_home(me.window);
    });
    return ok;
}
// The keys Vein keeps for itself while a page has the keyboard. Command plays the part Control has on a PC.
- (BOOL)performKeyEquivalent:(NSEvent *)e {
    if (![self mine]) return NO; // every view in the window is asked
    NSEventModifierFlags m = e.modifierFlags & (NSEventModifierFlagCommand | NSEventModifierFlagShift | NSEventModifierFlagControl | NSEventModifierFlagOption);
    BOOL cmd = m & NSEventModifierFlagCommand, shift = m & NSEventModifierFlagShift, ctrl = m & NSEventModifierFlagControl, alt = m & NSEventModifierFlagOption;
    NSString *s = e.charactersIgnoringModifiers.lowercaseString;
    unichar k = s.length ? [s characterAtIndex:0] : 0;
    int code = 0;
    BOOL stay = NO; // the keyboard stays with the page
    if (ctrl && !cmd && !alt && (k == '\t' || k == 25)) code = 9;
    else if (cmd && !ctrl && !alt) {
        if (!shift && k == '[') { code = 37; stay = YES; }
        else if (!shift && k == ']') { code = 39; stay = YES; }
        else if (!shift && k == 'r') { code = 'R'; stay = YES; }
        else if (k == '=' || k == '+') { code = 187; stay = YES; }
        else if (!shift && k == '-') { code = 189; stay = YES; }
        else if (!shift && k == '0') { code = '0'; stay = YES; }
        else if (k == '\\' || k == '|') code = 220;
        else if (!shift && k && k < 128 && strchr("ltwdbi", k)) code = k - 32;
        else if (shift && k && k < 128 && strchr("ehd", k)) code = k - 32;
        else if (shift && k == ' ') { code = 32; stay = YES; }
    }
    // In the editor most of them belong to the document: bold, italic, indent, zoom.
    if (self.page.editor && cmd && code != 220 && !(shift && strchr("EHD ", code)) && code != 'T' && code != 'W') code = 0;
    if (code && self.page) {
        BOOL side = code == 37 || code == 39; // Alt on a PC
        note('k', self.page.ident, [NSString stringWithFormat:@"%d %d", code, side ? 4 : 1 | (shift ? 2 : 0)]);
        if (!stay) vein_mac_keys_home(self.window);
        return YES;
    }
    if ([super performKeyEquivalent:e]) return YES;
    if (cmd && !ctrl && !alt) {
        SEL act = k == 'c' ? @selector(copy:) : k == 'x' ? @selector(cut:) : k == 'v' ? @selector(paste:) : k == 'a' ? @selector(selectAll:)
            : k == 'z' ? (shift ? NSSelectorFromString(@"redo:") : NSSelectorFromString(@"undo:")) : NULL;
        if (act) return [NSApp sendAction:act to:nil from:self];
    }
    return NO;
}
@end

@implementation VeinPage

+ (WKWebViewConfiguration *)rules {
    WKWebViewConfiguration *c = [WKWebViewConfiguration new];
    // A test run keeps nothing, and never sees the person's cookies.
    const char *apart = getenv("VEIN_HOME");
    c.websiteDataStore = apart && *apart ? WKWebsiteDataStore.nonPersistentDataStore : WKWebsiteDataStore.defaultDataStore;
    c.applicationNameForUserAgent = @"Version/26.0 Safari/605.1.15"; // what WebKit pages expect to be told
    c.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    c.preferences.elementFullscreenEnabled = YES;
    c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeAll;
    return c;
}

- (instancetype)initWithPane:(uint64_t)pane address:(NSString *)url {
    self = [super init];
    _editor = [url hasPrefix:@"file:"] && [url hasSuffix:@"#vein-editor"];
    _ident = pane; _problem = @""; _saving = [NSMutableDictionary new];
    _web = [[VeinWeb alloc] initWithFrame:NSMakeRect(0, 0, 800, 600) configuration:VeinPage.rules];
    _web.page = self; _web.navigationDelegate = self; _web.UIDelegate = self;
    _web.allowsBackForwardNavigationGestures = YES; _web.allowsMagnification = YES;
    for (NSString *k in @[ @"title", @"URL", @"loading", @"canGoBack", @"canGoForward" ]) [_web addObserver:self forKeyPath:k options:0 context:NULL];
    [self go:url];
    return self;
}
- (NSView *)view { return _web; }
- (void)observeValueForKeyPath:(NSString *)k ofObject:(id)o change:(NSDictionary *)c context:(void *)x { (void)k; (void)o; (void)c; (void)x; wake(); }

- (void)go:(NSString *)url {
    NSURL *u = [NSURL URLWithString:url];
    self.want = url; self.failed = self.behind = NO; self.problem = @"";
    if (!u) { [self broke:@"That address does not work."]; return; }
    if (u.isFileURL) [_web loadFileURL:u allowingReadAccessToURL:[NSURL fileURLWithPath:u.path.stringByDeletingLastPathComponent isDirectory:YES]];
    else [_web loadRequest:[NSURLRequest requestWithURL:u]];
}
- (void)broke:(NSString *)why { self.failed = YES; self.problem = flat(why); wake(); }
- (int)state { return self.failed ? 4 : _web.loading ? 1 : 2; }
- (NSString *)info {
    NSString *at = self.failed || !_web.URL ? self.want : _web.URL.absoluteString;
    return [NSString stringWithFormat:@"%@\n%@\n%d%d\n%@", flat(at), self.failed ? @"" : flat(_web.title), self.behind || _web.canGoBack, _web.canGoForward, self.problem];
}

- (void)command:(uint32_t)what {
    if (what == 10) { BOOL there = self.behind; self.failed = self.behind = NO; self.problem = @""; if (there) wake(); else [_web goBack]; }
    else if (what == 11) { self.failed = self.behind = NO; self.problem = @""; [_web goForward]; }
    else if (what == 12) { if (self.failed || !_web.URL) [self go:self.want]; else [_web reload]; }
    else if (what == 13) [_web stopLoading];
    else if (what == 14) _web.pageZoom = MIN(5.0, _web.pageZoom * 1.2);
    else if (what == 15) _web.pageZoom = MAX(0.3, _web.pageZoom / 1.2);
    else if (what == 16) _web.pageZoom = 1.0;
    else if (what == 17) { g_gifts++; g_given = YES; [_web.window makeFirstResponder:_web]; g_given = NO; }
}

- (void)give:(NSString *)paths {
    void (^go)(NSArray<NSURL *> *) = self.files;
    self.files = nil;
    if (!go) return;
    NSMutableArray<NSURL *> *all = [NSMutableArray new];
    for (NSString *p in [paths componentsSeparatedByString:@"\n"]) if (p.length) [all addObject:[NSURL fileURLWithPath:p]];
    go(all.count ? all : nil);
}

- (void)close {
    [self give:@""];
    for (NSString *k in @[ @"title", @"URL", @"loading", @"canGoBack", @"canGoForward" ]) [_web removeObserver:self forKeyPath:k];
    _web.navigationDelegate = nil; _web.UIDelegate = nil; _web.page = nil;
    [_web stopLoading];
    [_web removeFromSuperview];
}

// ---- an agent's questions and presses, in the words of Chromium's developer tools

- (void)ask:(NSDictionary *)q {
    NSString *what = q[@"method"];
    NSDictionary *p = q[@"params"];
    uint64_t number = [q[@"id"] unsignedLongLongValue];
    if (![what isKindOfClass:NSString.class] || ![p isKindOfClass:NSDictionary.class]) return;
    if ([what isEqualToString:@"Runtime.evaluate"]) {
        __weak VeinPage *me = self;
        // A world of its own: the page's scripts can neither see nor fake what Vein keeps there.
        [_web evaluateJavaScript:p[@"expression"] ?: @"" inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id r, NSError *e) {
            if (!number || !me) return;
            NSDictionary *a = @{ @"result" : r && [NSJSONSerialization isValidJSONObject:@[ r ]] ? @{ @"value" : r } : @{} };
            NSString *s = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:a options:0 error:NULL] encoding:NSUTF8StringEncoding];
            note('a', me.ident, [NSString stringWithFormat:@"%llu %d %@", (unsigned long long)number, e == nil, s]);
        }];
        return;
    }
    // Real presses, so the page takes them for the person's. Clicking it also needs the keyboard here.
    if (![_web mine]) { self.agent = YES; [_web.window makeFirstResponder:_web]; self.agent = NO; }
    NSInteger win = _web.window.windowNumber;
    NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
    if ([what isEqualToString:@"Input.dispatchMouseEvent"]) {
        double k = _web.pageZoom * _web.magnification;
        NSPoint at = NSMakePoint([p[@"x"] doubleValue] * k, [p[@"y"] doubleValue] * k);
        if (!NSPointInRect(at, _web.bounds)) return;
        if (!_web.isFlipped) at.y = _web.bounds.size.height - at.y;
        at = [_web convertPoint:at toView:nil];
        NSString *t = p[@"type"];
        NSEventType kind = [t isEqualToString:@"mousePressed"] ? NSEventTypeLeftMouseDown : [t isEqualToString:@"mouseReleased"] ? NSEventTypeLeftMouseUp : NSEventTypeMouseMoved;
        NSEvent *e = [NSEvent mouseEventWithType:kind location:at modifierFlags:0 timestamp:now windowNumber:win context:nil eventNumber:0 clickCount:kind == NSEventTypeMouseMoved ? 0 : 1 pressure:kind == NSEventTypeLeftMouseDown];
        if (kind == NSEventTypeLeftMouseDown) [_web mouseDown:e]; else if (kind == NSEventTypeLeftMouseUp) [_web mouseUp:e]; else [_web mouseMoved:e];
    } else if ([what isEqualToString:@"Input.insertText"]) {
        [(id<NSTextInputClient>)_web insertText:p[@"text"] ?: @"" replacementRange:NSMakeRange(NSNotFound, 0)];
    } else if ([what isEqualToString:@"Input.dispatchKeyEvent"]) {
        static const struct { int pc; unsigned short mac; unichar c; } KEYS[] = { { 13, 36, '\r' }, { 9, 48, '\t' }, { 27, 53, 27 }, { 40, 125, NSDownArrowFunctionKey }, { 38, 126, NSUpArrowFunctionKey }, { 8, 51, 127 } };
        BOOL down = [p[@"type"] isEqualToString:@"keyDown"];
        for (size_t i = 0; i < sizeof KEYS / sizeof *KEYS; i++) if (KEYS[i].pc == [p[@"windowsVirtualKeyCode"] intValue]) {
            NSString *c = [NSString stringWithCharacters:&KEYS[i].c length:1];
            NSEvent *e = [NSEvent keyEventWithType:down ? NSEventTypeKeyDown : NSEventTypeKeyUp location:NSZeroPoint modifierFlags:0 timestamp:now windowNumber:win context:nil characters:c charactersIgnoringModifiers:c isARepeat:NO keyCode:KEYS[i].mac];
            if (down) [_web keyDown:e]; else [_web keyUp:e];
        }
    }
}

// ---- loading

- (void)webView:(WKWebView *)w didStartProvisionalNavigation:(WKNavigation *)n { (void)n; if (w == _web) { self.failed = self.behind = NO; self.problem = @""; wake(); } }
- (void)webView:(WKWebView *)w didFinishNavigation:(WKNavigation *)n { (void)w; (void)n; wake(); }
- (void)webView:(WKWebView *)w didFailNavigation:(WKNavigation *)n withError:(NSError *)e { [self webView:w didFailProvisionalNavigation:n withError:e]; }
- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)e {
    (void)n;
    // Stopped by the person, or turned into a download: the page that was there stays.
    if (w != _web || e.code == NSURLErrorCancelled || ([e.domain isEqualToString:@"WebKitErrorDomain"] && e.code == 102)) { wake(); return; }
    NSURL *u = e.userInfo[NSURLErrorFailingURLErrorKey];
    if (u) self.want = u.absoluteString;
    [self broke:e.localizedDescription];
    self.behind = w.backForwardList.currentItem != nil;
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { if (w == _web) { if (w.URL) self.want = w.URL.absoluteString; [self broke:@"The page stopped working."]; } }

- (void)webView:(WKWebView *)w decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))say {
    NSURL *u = a.request.URL;
    NSString *s = u.scheme.lowercaseString;
    BOOL link = a.navigationType == WKNavigationTypeLinkActivated;
    if (![@[ @"http", @"https", @"about", @"data", @"blob", @"file" ] containsObject:s ?: @""]) {
        // A mail or phone link the person pressed goes to the program for it. Nothing else may start programs.
        if (link && [@[ @"mailto", @"tel" ] containsObject:s ?: @""]) [NSWorkspace.sharedWorkspace openURL:u];
        say(WKNavigationActionPolicyCancel);
    } else if (a.shouldPerformDownload) say(WKNavigationActionPolicyDownload);
    else if (w == _web && link && ((a.modifierFlags & NSEventModifierFlagCommand) || a.buttonNumber == 4)) { note('w', self.ident, u.absoluteString); say(WKNavigationActionPolicyCancel); }
    else say(WKNavigationActionPolicyAllow);
}
- (void)webView:(WKWebView *)w decidePolicyForNavigationResponse:(WKNavigationResponse *)r decisionHandler:(void (^)(WKNavigationResponsePolicy))say {
    (void)w;
    NSString *how = [r.response isKindOfClass:NSHTTPURLResponse.class] ? [(NSHTTPURLResponse *)r.response valueForHTTPHeaderField:@"Content-Disposition"] : nil;
    say(!r.canShowMIMEType || [how.lowercaseString hasPrefix:@"attachment"] ? WKNavigationResponsePolicyDownload : WKNavigationResponsePolicyAllow);
}

// ---- downloads go to the Downloads folder under a free name, like in any browser

- (void)webView:(WKWebView *)w navigationAction:(WKNavigationAction *)a didBecomeDownload:(WKDownload *)d { (void)w; (void)a; d.delegate = self; }
- (void)webView:(WKWebView *)w navigationResponse:(WKNavigationResponse *)r didBecomeDownload:(WKDownload *)d { (void)w; (void)r; d.delegate = self; }
- (void)download:(WKDownload *)d decideDestinationUsingResponse:(NSURLResponse *)r suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))say {
    (void)r;
    NSURL *dir = [NSFileManager.defaultManager URLsForDirectory:NSDownloadsDirectory inDomains:NSUserDomainMask].firstObject;
    const char *apart = getenv("VEIN_HOME");
    if (apart && *apart) dir = [NSURL fileURLWithPath:@(apart)];
    NSString *leaf = [[name stringByReplacingOccurrencesOfString:@"/" withString:@"_"] stringByReplacingOccurrencesOfString:@":" withString:@"_"];
    while ([leaf hasPrefix:@"."]) leaf = [leaf substringFromIndex:1];
    if (!leaf.length) leaf = @"download";
    NSURL *to = [dir URLByAppendingPathComponent:leaf];
    for (int i = 2; i < 1000 && [NSFileManager.defaultManager fileExistsAtPath:to.path]; i++) {
        NSString *e = leaf.pathExtension, *n = [NSString stringWithFormat:@"%@ (%d)", leaf.stringByDeletingPathExtension, i];
        to = [dir URLByAppendingPathComponent:e.length ? [n stringByAppendingPathExtension:e] : n];
    }
    self.saving[[NSValue valueWithNonretainedObject:d]] = to;
    say(to);
}
- (void)downloadDidFinish:(WKDownload *)d {
    NSValue *k = [NSValue valueWithNonretainedObject:d];
    NSURL *to = self.saving[k];
    [self.saving removeObjectForKey:k];
    if (!to) return;
    // Marked as coming from the web, so macOS checks a program in it before the first start.
    NSURL *from = d.originalRequest.URL;
    NSMutableDictionary *q = [@{ (id)kLSQuarantineAgentNameKey : @"Vein", (id)kLSQuarantineTypeKey : (id)kLSQuarantineTypeWebDownload } mutableCopy];
    if (from) q[(id)kLSQuarantineDataURLKey] = from;
    [to setResourceValue:q forKey:NSURLQuarantinePropertiesKey error:NULL];
    note('l', self.ident, to.path);
}
- (void)download:(WKDownload *)d didFailWithError:(NSError *)e resumeData:(NSData *)r { (void)e; (void)r; [self.saving removeObjectForKey:[NSValue valueWithNonretainedObject:d]]; }

// ---- what pages may ask

// Links meant for a new tab become a tab of Vein. Pop-up windows with a size of their own stay windows.
- (WKWebView *)webView:(WKWebView *)w createWebViewWithConfiguration:(WKWebViewConfiguration *)c forNavigationAction:(WKNavigationAction *)a windowFeatures:(WKWindowFeatures *)f {
    if (!f.width && !f.height) { if (a.request.URL.absoluteString.length) note('w', self.ident, a.request.URL.absoluteString); return nil; }
    NSRect r = NSMakeRect(0, 0, MIN(1200, MAX(320, f.width.doubleValue ?: 500)), MIN(900, MAX(240, f.height.doubleValue ?: 600)));
    NSWindow *n = [[NSWindow alloc] initWithContentRect:r styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    n.releasedWhenClosed = NO;
    WKWebView *v = [[WKWebView alloc] initWithFrame:r configuration:c];
    v.UIDelegate = self; v.navigationDelegate = self;
    n.contentView = v;
    n.title = a.request.URL.host ?: w.URL.host ?: @"";
    [n center];
    [n makeKeyAndOrderFront:nil];
    if (!g_popups) g_popups = [NSMutableArray new];
    [g_popups addObject:n];
    __block id watch = [NSNotificationCenter.defaultCenter addObserverForName:NSWindowWillCloseNotification object:n queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *x) {
        [NSNotificationCenter.defaultCenter removeObserver:watch]; watch = nil;
        dispatch_async(dispatch_get_main_queue(), ^{ [g_popups removeObject:x.object]; });
    }];
    return v;
}
// The address a pop-up shows is part of telling a real sign-in page from a fake one.
- (void)webView:(WKWebView *)w didCommitNavigation:(WKNavigation *)n { (void)n; if (w != _web) w.window.title = w.URL.host ?: @""; }
- (void)webViewDidClose:(WKWebView *)w { if (w != _web) [w.window close]; }

- (void)webView:(WKWebView *)w runOpenPanelWithParameters:(WKOpenPanelParameters *)p initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(NSArray<NSURL *> *))say {
    (void)f;
    if (w != _web) { // a pop-up has no folder view beside it
        NSOpenPanel *o = [NSOpenPanel openPanel];
        o.allowsMultipleSelection = p.allowsMultipleSelection; o.canChooseDirectories = p.allowsDirectories; o.canChooseFiles = !p.allowsDirectories;
        [o beginSheetModalForWindow:w.window completionHandler:^(NSModalResponse r) { say(r == NSModalResponseOK ? o.URLs : nil); }];
        return;
    }
    if (self.files) self.files(nil);
    self.files = say;
    note('p', self.ident, [NSString stringWithFormat:@"%d ", p.allowsDirectories ? 2 : p.allowsMultipleSelection ? 1 : 0]);
}
// Camera, microphone and the like are not Vein's to give.
- (void)webView:(WKWebView *)w requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)o initiatedByFrame:(WKFrameInfo *)f type:(WKMediaCaptureType)t decisionHandler:(void (^)(WKPermissionDecision))say { (void)w; (void)o; (void)f; (void)t; say(WKPermissionDecisionDeny); }

- (void)box:(WKWebView *)w from:(WKFrameInfo *)f text:(NSString *)t field:(NSTextField *)field cancel:(BOOL)cancel then:(void (^)(BOOL))then {
    if (!w.window) { then(NO); return; }
    NSAlert *a = [NSAlert new];
    a.messageText = f.securityOrigin.host.length ? [f.securityOrigin.host stringByAppendingString:@" says"] : @"This page says";
    a.informativeText = t.length > 2000 ? [t substringToIndex:2000] : t;
    [a addButtonWithTitle:@"OK"];
    if (cancel) [a addButtonWithTitle:@"Cancel"];
    a.accessoryView = field;
    [a beginSheetModalForWindow:w.window completionHandler:^(NSModalResponse r) { then(r == NSAlertFirstButtonReturn); }];
}
- (void)webView:(WKWebView *)w runJavaScriptAlertPanelWithMessage:(NSString *)t initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(void))say { [self box:w from:f text:t field:nil cancel:NO then:^(BOOL ok) { (void)ok; say(); }]; }
- (void)webView:(WKWebView *)w runJavaScriptConfirmPanelWithMessage:(NSString *)t initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(BOOL))say { [self box:w from:f text:t field:nil cancel:YES then:say]; }
- (void)webView:(WKWebView *)w runJavaScriptTextInputPanelWithPrompt:(NSString *)t defaultText:(NSString *)d initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(NSString *))say {
    NSTextField *i = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 260, 24)];
    i.stringValue = d ?: @"";
    [self box:w from:f text:t field:i cancel:YES then:^(BOOL ok) { say(ok ? i.stringValue : nil); }];
}
@end

// The next thing a page asked of Vein: "KIND PANE TEXT". 0 when there is none.
int32_t vein_web_next(uint8_t *out, size_t cap, uint64_t *len) {
    @autoreleasepool {
        *len = 0;
        if (!g_notes.count) return 0;
        NSData *d = [g_notes.firstObject dataUsingEncoding:NSUTF8StringEncoding];
        [g_notes removeObjectAtIndex:0];
        size_t n = d.length < cap ? d.length : cap;
        memcpy(out, d.bytes, n);
        *len = n;
        return 1;
    }
}
