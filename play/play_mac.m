// Sound through an audio queue, pictures into the pane's layer.
#import <AudioToolbox/AudioToolbox.h>
#import <QuartzCore/QuartzCore.h>

struct Sound { AudioQueueRef q; AudioQueueBufferRef b[PIECES]; _Atomic int taken[PIECES]; int next; bool on, still; int64_t last; };

static void sound_back(void *u, AudioQueueRef q, AudioQueueBufferRef b) { (void)q; Sound *s = u; for (int i = 0; i < PIECES; i++) if (s->b[i] == b) s->taken[i] = 0; }
static Sound *sound_open(void) {
    Sound *s = calloc(1, sizeof *s);
    AudioStreamBasicDescription f = { RATE, kAudioFormatLinearPCM, kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked, 4, 1, 4, 2, 16, 0 };
    if (!s || AudioQueueNewOutput(&f, sound_back, s, NULL, NULL, 0, &s->q) != noErr) { free(s); return NULL; }
    for (int i = 0; i < PIECES; i++) if (AudioQueueAllocateBuffer(s->q, PIECE * 4, &s->b[i]) != noErr) { AudioQueueDispose(s->q, true); free(s); return NULL; }
    return s;
}
static bool sound_room(Sound *s) { return !s->taken[s->next]; }
static void sound_put(Sound *s, const int16_t *b, int frames) {
    AudioQueueBufferRef to = s->b[s->next];
    memcpy(to->mAudioData, b, (size_t)frames * 4); to->mAudioDataByteSize = (UInt32)frames * 4;
    s->taken[s->next] = 1;
    if (AudioQueueEnqueueBuffer(s->q, to, 0, NULL) != noErr) s->taken[s->next] = 0;
    s->next = (s->next + 1) % PIECES;
    if (!s->on && !s->still) s->on = AudioQueueStart(s->q, NULL) == noErr;
}
static int64_t sound_played(Sound *s) {
    AudioTimeStamp t;
    if (s->on && AudioQueueGetCurrentTime(s->q, NULL, &t, NULL) == noErr && (t.mFlags & kAudioTimeStampSampleTimeValid) && t.mSampleTime > (double)s->last) s->last = (int64_t)t.mSampleTime;
    return s->last;
}
static void sound_pause(Sound *s, bool still) { s->still = still; if (still) { if (s->on) AudioQueuePause(s->q); } else if (s->on) AudioQueueStart(s->q, NULL); }
static void sound_clear(Sound *s) { AudioQueueStop(s->q, true); for (int i = 0; i < PIECES; i++) s->taken[i] = 0; s->next = 0; s->last = 0; s->on = false; }
static void sound_volume(Sound *s, float v) { AudioQueueSetParameter(s->q, kAudioQueueParam_Volume, v); }
static void sound_close(Sound *s) { AudioQueueDispose(s->q, true); free(s); }

// The layer makes the picture fit, on the graphics card.
static void screen_size(Play *p, int w, int h, int *to_w, int *to_h) { (void)p; *to_w = w; *to_h = h; }
static void screen_show(Play *p) {
    @autoreleasepool {
        NSData *d = [NSData dataWithBytes:p->bits length:(NSUInteger)p->w * (NSUInteger)p->h * 4];
        CGDataProviderRef from = CGDataProviderCreateWithCFData((__bridge CFDataRef)d);
        CGColorSpaceRef c = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGImageRef i = CGImageCreate((size_t)p->w, (size_t)p->h, 8, 32, (size_t)p->w * 4, c, kCGBitmapByteOrder32Little | (CGBitmapInfo)kCGImageAlphaNoneSkipFirst, from, NULL, false, kCGRenderingIntentDefault);
        [CATransaction begin]; [CATransaction setDisableActions:YES];
        ((__bridge CALayer *)p->where).contents = (__bridge id)i;
        [CATransaction commit]; [CATransaction flush];
        CGImageRelease(i); CGColorSpaceRelease(c); CGDataProviderRelease(from);
    }
}
