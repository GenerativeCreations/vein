// A web page as an ordinary view (web_mac.m).
#pragma once
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#include <stdint.h>

void vein_mac_keys_home(NSWindow *w); // gives the keyboard back to Vein itself

@interface VeinPage : NSObject
- (instancetype)initWithPane:(uint64_t)pane address:(NSString *)url;
- (NSView *)view;
- (void)go:(NSString *)url;
- (int)state;       // 1 loading, 2 ready, 4 failed
- (NSString *)info; // address, title, can go back and forward, what went wrong: a line each
- (void)command:(uint32_t)what;
- (void)give:(NSString *)paths;
- (void)ask:(NSDictionary *)question;
- (void)close;
@end

@interface VeinWeb : WKWebView
@property(nonatomic, weak) VeinPage *page;
- (BOOL)mine; // true while the page has the keyboard
@end
