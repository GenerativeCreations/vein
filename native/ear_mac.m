// The Mac's half of ear.c: permission for the microphone, the microphone, and the talk key.
#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>
#import <AudioToolbox/AudioToolbox.h>
#include <sys/sysctl.h>

enum { RATE = 16000, CHUNK = RATE / 10, ROOM = RATE * 8 };
enum { LISTENING = 4, NO_MIC = 6, NOT_ALLOWED = 8 };

int vein_mac_library(const char *name, char *out, size_t cap) {
    NSString *p = [NSBundle.mainBundle.privateFrameworksPath stringByAppendingPathComponent:[NSString stringWithFormat:@"lib%s.dylib", name]];
    return p && [NSFileManager.defaultManager fileExistsAtPath:p] && [p getFileSystemRepresentation:out maxLength:cap];
}
int cores(void) { int n = 0; size_t s = sizeof n; return sysctlbyname("hw.perflevel0.physicalcpu", &n, &s, NULL, 0) == 0 && n > 0 ? n * 2 : 4; } // ear.c halves it

static AudioQueueRef g_q;
static float g_ring[ROOM];
static size_t g_in, g_out; // both only grow
static NSCondition *g_more;

static void sound(void *u, AudioQueueRef q, AudioQueueBufferRef b, const AudioTimeStamp *t, UInt32 k, const AudioStreamPacketDescription *d) {
    (void)u; (void)t; (void)k; (void)d;
    const float *p = b->mAudioData; size_t n = b->mAudioDataByteSize / sizeof(float);
    [g_more lock];
    for (size_t i = 0; i < n && g_in - g_out < ROOM; i++) g_ring[g_in++ % ROOM] = p[i];
    [g_more signal]; [g_more unlock];
    AudioQueueEnqueueBuffer(q, b, 0, NULL);
}

int mic_open(void) {
    @autoreleasepool {
        // The first time, macOS asks. This thread can wait for the answer; the window goes on.
        dispatch_semaphore_t said = dispatch_semaphore_create(0);
        __block BOOL yes = NO;
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL ok) { yes = ok; dispatch_semaphore_signal(said); }];
        dispatch_semaphore_wait(said, DISPATCH_TIME_FOREVER);
        if (!yes) return NOT_ALLOWED;
        if (!g_more) g_more = [NSCondition new];
        g_in = g_out = 0;
        AudioStreamBasicDescription f = { .mSampleRate = RATE, .mFormatID = kAudioFormatLinearPCM, .mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
            .mBytesPerPacket = 4, .mFramesPerPacket = 1, .mBytesPerFrame = 4, .mChannelsPerFrame = 1, .mBitsPerChannel = 32 };
        if (AudioQueueNewInput(&f, sound, NULL, NULL, NULL, 0, &g_q) != noErr) { g_q = NULL; return NO_MIC; }
        for (int i = 0; i < 4; i++) { AudioQueueBufferRef b; if (AudioQueueAllocateBuffer(g_q, CHUNK * 2, &b) == noErr) AudioQueueEnqueueBuffer(g_q, b, 0, NULL); }
        return AudioQueueStart(g_q, NULL) == noErr ? LISTENING : NO_MIC;
    }
}

int mic_read(float *out) {
    @autoreleasepool {
        [g_more lock];
        if (g_in == g_out) [g_more waitUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.06]];
        int n = 0;
        while (n < CHUNK && g_out < g_in) out[n++] = g_ring[g_out++ % ROOM];
        [g_more unlock];
        return n;
    }
}
void mic_close(void) { if (g_q) { AudioQueueStop(g_q, true); AudioQueueDispose(g_q, true); g_q = NULL; } }

// 1 while Command, Shift and Space are down.
int32_t vein_ear_key(void) {
    CGEventFlags f = CGEventSourceFlagsState(kCGEventSourceStateCombinedSessionState);
    return (f & kCGEventFlagMaskCommand) && (f & kCGEventFlagMaskShift) && CGEventSourceKeyState(kCGEventSourceStateCombinedSessionState, 49);
}
