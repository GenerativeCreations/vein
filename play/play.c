// Plays the sound and film that the system cannot: Ogg, Opus, AIFF, MPEG-2, DVD and the like. The decoding is FFmpeg's.
// A library of its own, built by build.sh. Vein loads it only when a file needs it.
//
// One thread reads, decodes, feeds the sound card and hands over pictures. Sound leads: a picture is shown when the
// sound has come as far. Without sound the clock on the wall leads.
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/audio_fifo.h>
#include <libavutil/imgutils.h>
#include <libavutil/time.h>
#include <libswresample/swresample.h>
#include <libswscale/swscale.h>

enum { LOADING = 1, PLAYING, PAUSED, FAILED, ENDED = 6 };  // as vein/native.blood has them
enum { RATE = 48000, PIECE = 1920, PIECES = 6, FRAMES = 12, MOST_FRAMES = 90 };
#define NEVER INT64_MIN

typedef struct Play Play;
typedef struct Sound Sound;
// What each system brings. A sound card takes pieces of PIECE frames, 16 bits, two sides.
static Sound *sound_open(void);
static bool sound_room(Sound *s);
static void sound_put(Sound *s, const int16_t *b, int frames);
static int64_t sound_played(Sound *s);                     // frames heard since the last clear
static void sound_pause(Sound *s, bool still);
static void sound_clear(Sound *s);
static void sound_volume(Sound *s, float v);
static void sound_close(Sound *s);
static void screen_size(Play *p, int w, int h, int *to_w, int *to_h);   // how large a picture of w by h should be made
static void screen_show(Play *p);                          // p->bits has a new picture; p->lock is held

#ifdef _WIN32
#include <windows.h>
#include <process.h>
typedef HANDLE Thread; typedef CRITICAL_SECTION Lock;
#define lock_make(l) InitializeCriticalSection(l)
#define lock_drop(l) DeleteCriticalSection(l)
#define lock_on(l) EnterCriticalSection(l)
#define lock_off(l) LeaveCriticalSection(l)
#define SHARED __declspec(dllexport)
#else
#include <pthread.h>
typedef pthread_t Thread; typedef pthread_mutex_t Lock;
#define lock_make(l) pthread_mutex_init(l, NULL)
#define lock_drop(l) pthread_mutex_destroy(l)
#define lock_on(l) pthread_mutex_lock(l)
#define lock_off(l) pthread_mutex_unlock(l)
#define SHARED __attribute__((visibility("default")))
#endif

struct Play {
    Thread thread;
    Lock lock;
    void *where;                                           // the window or layer pictures go to
    char *path;
    _Atomic int state, quit, still, film;
    _Atomic int64_t at, length, seek;                      // microseconds
    _Atomic int volume;                                    // thousandths
    uint8_t *bits; int w, h, room;                         // the picture shown now, blue first
    // Only the thread touches what follows.
    AVFormatContext *in;
    AVCodecContext *ac, *vc;
    int ai, vi;
    SwrContext *swr; struct SwsContext *sws;
    AVAudioFifo *fifo;
    Sound *sound;
    AVFrame *line[MOST_FRAMES + 1]; int64_t when[MOST_FRAMES + 1]; int lined;
    int64_t start;                                         // the file's own first moment
    int64_t heard_from, next_sound;                        // the moment the sound since the last clear began, and where the next piece goes
    int64_t wall, wall_at;                                 // the clock on the wall, and the moment it stood for
    int64_t drop_to;                                       // after a jump: what lies before this is not heard or seen
    int64_t film_next, film_step;
    bool eof, fed, owed, by_wall;                          // owed: show the next picture even while still
};

static int stop_reading(void *p) { return ((Play *)p)->quit; }

static AVCodecContext *decoder(AVStream *s) {
    const AVCodec *c = avcodec_find_decoder(s->codecpar->codec_id);
    AVCodecContext *x = c ? avcodec_alloc_context3(c) : NULL;
    if (!x) return NULL;
    x->thread_count = s->codecpar->codec_type == AVMEDIA_TYPE_VIDEO ? 4 : 1;
    x->pkt_timebase = s->time_base;
    if (avcodec_parameters_to_context(x, s->codecpar) < 0 || avcodec_open2(x, c, NULL) < 0) avcodec_free_context(&x);
    return x;
}

static bool open_file(Play *p) {
    size_t n = strlen(p->path) + 6;
    char *url = malloc(n);
    p->in = avformat_alloc_context();
    if (!url || !p->in) { free(url); return false; }
    snprintf(url, n, "file:%s", p->path);
    p->in->interrupt_callback = (AVIOInterruptCB){ stop_reading, p };
    int r = avformat_open_input(&p->in, url, NULL, NULL);
    free(url);
    if (r < 0 || avformat_find_stream_info(p->in, NULL) < 0) return false;
    p->ai = av_find_best_stream(p->in, AVMEDIA_TYPE_AUDIO, -1, -1, NULL, 0);
    p->vi = av_find_best_stream(p->in, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0);
    if (p->vi >= 0 && (p->in->streams[p->vi]->disposition & AV_DISPOSITION_ATTACHED_PIC)) p->vi = -1;   // the cover of an album
    if (p->ai >= 0 && !(p->ac = decoder(p->in->streams[p->ai]))) p->ai = -1;
    if (p->vi >= 0 && !(p->vc = decoder(p->in->streams[p->vi]))) p->vi = -1;
    if (p->ai < 0 && p->vi < 0) return false;
    for (unsigned i = 0; i < p->in->nb_streams; i++) p->in->streams[i]->discard = (int)i == p->ai || (int)i == p->vi ? AVDISCARD_DEFAULT : AVDISCARD_ALL;
    p->start = p->in->start_time == AV_NOPTS_VALUE ? 0 : p->in->start_time;
    p->length = p->in->duration == AV_NOPTS_VALUE || p->in->duration < 0 ? 0 : p->in->duration;
    if (p->vi >= 0) {
        AVRational f = av_guess_frame_rate(p->in, p->in->streams[p->vi], NULL);
        p->film_step = f.num > 0 && f.den > 0 ? av_rescale(1000000, f.den, f.num) : 40000;
        p->film = 1;
    }
    if (p->ai >= 0) { p->fifo = av_audio_fifo_alloc(AV_SAMPLE_FMT_S16, 2, RATE); p->sound = sound_open(); if (!p->fifo) return false; }
    return true;
}

static int64_t moment(Play *p, AVFrame *f, int stream) {
    int64_t t = f->best_effort_timestamp;
    return t == AV_NOPTS_VALUE ? NEVER : av_rescale_q(t, p->in->streams[stream]->time_base, AV_TIME_BASE_Q) - p->start;
}

static void take_sound(Play *p, AVFrame *f) {
    int64_t t = moment(p, f, p->ai), lasts = f->sample_rate > 0 ? av_rescale(f->nb_samples, 1000000, f->sample_rate) : 0;
    if (f->sample_rate <= 0) return;
    if (p->drop_to != NEVER && t != NEVER && t + lasts <= p->drop_to) return;
    AVChannelLayout two = AV_CHANNEL_LAYOUT_STEREO, from;
    if (f->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_default(&from, f->ch_layout.nb_channels);
    else if (av_channel_layout_copy(&from, &f->ch_layout) < 0) return;
    // A file may change its rate or sides halfway.
    swr_alloc_set_opts2(&p->swr, &two, AV_SAMPLE_FMT_S16, RATE, &from, f->format, f->sample_rate, 0, NULL);
    av_channel_layout_uninit(&from);
    if (!p->swr || (!swr_is_initialized(p->swr) && swr_init(p->swr) < 0)) return;
    int room = swr_get_out_samples(p->swr, f->nb_samples);
    int16_t *b = room > 0 ? malloc((size_t)room * 4) : NULL;
    if (!b) return;
    uint8_t *out[1] = { (uint8_t *)b };
    int n = swr_convert(p->swr, out, room, (const uint8_t **)f->extended_data, f->nb_samples);
    if (n > 0) {
        if (p->next_sound == NEVER) p->next_sound = p->heard_from = t != NEVER ? (t < 0 ? 0 : t) : p->drop_to != NEVER ? p->drop_to : 0;
        void *in[1] = { b };
        av_audio_fifo_write(p->fifo, in, n);
    }
    free(b);
}

static void take_picture(Play *p, AVFrame *f) {
    int64_t t = moment(p, f, p->vi);
    if (t == NEVER) t = p->film_next;
    p->film_next = t + p->film_step;
    if (p->drop_to != NEVER && t + p->film_step <= p->drop_to) { av_frame_unref(f); return; }
    if (p->lined > MOST_FRAMES) { av_frame_free(&p->line[0]); memmove(p->line, p->line + 1, sizeof *p->line * (size_t)--p->lined); memmove(p->when, p->when + 1, sizeof *p->when * (size_t)p->lined); }
    AVFrame *own = av_frame_alloc();
    if (!own) return;
    av_frame_move_ref(own, f);
    p->line[p->lined] = own; p->when[p->lined++] = t;
}

static void decode(Play *p, AVPacket *k, AVFrame *f, int stream) {
    AVCodecContext *c = stream == p->ai ? p->ac : p->vc;
    if (!c) return;
    // A damaged packet is skipped, as every player does.
    avcodec_send_packet(c, k);
    while (avcodec_receive_frame(c, f) >= 0) { if (stream == p->ai) take_sound(p, f); else take_picture(p, f); av_frame_unref(f); }
}

static void show(Play *p, AVFrame *f) {
    AVRational a = av_guess_sample_aspect_ratio(p->in, p->in->streams[p->vi], f);
    int w = f->width, h = f->height, tw = 0, th = 0;
    if (w <= 0 || h <= 0) return;
    if (a.num > 0 && a.den > 0 && a.num != a.den) w = (int)av_rescale(w, a.num, a.den);
    screen_size(p, w, h, &tw, &th);
    if (tw < 2 || th < 2 || tw > 16384 || th > 16384) return;
    p->sws = sws_getCachedContext(p->sws, f->width, f->height, f->format, tw, th, AV_PIX_FMT_BGRA, SWS_BILINEAR, NULL, NULL, NULL);
    if (!p->sws) return;
    int full = f->color_range == AVCOL_RANGE_JPEG;
    sws_setColorspaceDetails(p->sws, sws_getCoefficients(f->colorspace == AVCOL_SPC_BT709 || (f->colorspace == AVCOL_SPC_UNSPECIFIED && f->height > 576) ? SWS_CS_ITU709 : SWS_CS_ITU601), full, sws_getCoefficients(SWS_CS_DEFAULT), 1, 0, 1 << 16, 1 << 16);
    lock_on(&p->lock);
    int need = tw * th * 4;
    if (need > p->room) { free(p->bits); p->bits = malloc((size_t)need + 64); p->room = p->bits ? need : 0; }
    if (p->bits) {
        uint8_t *to[1] = { p->bits }; int step[1] = { tw * 4 };
        sws_scale(p->sws, (const uint8_t *const *)f->data, f->linesize, 0, f->height, to, step);
        p->w = tw; p->h = th;
        screen_show(p);
    }
    lock_off(&p->lock);
}

static void forget_line(Play *p) { while (p->lined) av_frame_free(&p->line[--p->lined]); }

static int64_t now_at(Play *p) {
    if (p->sound && !p->by_wall) return p->heard_from == NEVER ? p->at : p->heard_from + av_rescale(sound_played(p->sound), 1000000, RATE);
    return p->still ? p->wall_at : p->wall_at + av_gettime_relative() - p->wall;
}
static void set_wall(Play *p, int64_t at) { p->wall_at = at; p->wall = av_gettime_relative(); }

static void jump(Play *p, int64_t to) {
    if (to < 0) to = 0;
    if (p->length > 0 && to > p->length) to = p->length;
    int64_t t = to + p->start;
    // These keep no list of whole pictures, so it starts a little early and passes over what comes before.
    bool bare = !strncmp(p->in->iformat->name, "mpeg", 4);
    if (bare) t -= 2000000;
    if (bare && t <= p->start + 1000000 && av_seek_frame(p->in, -1, 0, AVSEEK_FLAG_BYTE) >= 0) ;
    else if (avformat_seek_file(p->in, -1, INT64_MIN, t, t, 0) < 0 && av_seek_frame(p->in, -1, t, AVSEEK_FLAG_BACKWARD) < 0) {
        int64_t size = avio_size(p->in->pb);                // a bare stream has no times to look up
        if (size > 0 && p->length > 0) av_seek_frame(p->in, -1, av_rescale(size, to, p->length), AVSEEK_FLAG_BYTE);
    }
    if (p->ac) avcodec_flush_buffers(p->ac);
    if (p->vc) avcodec_flush_buffers(p->vc);
    if (p->fifo) av_audio_fifo_reset(p->fifo);
    if (p->swr) swr_close(p->swr);
    if (p->sound) sound_clear(p->sound);
    forget_line(p);
    p->drop_to = p->film_next = p->at = to;
    p->next_sound = p->heard_from = NEVER;
    p->eof = p->fed = false; p->by_wall = !p->sound; p->owed = true;
    set_wall(p, to);
}

// Gives the card what it has room for. True when it took something.
static bool feed(Play *p) {
    int have = p->fifo ? av_audio_fifo_size(p->fifo) : 0;
    if (!p->sound) { if (have) av_audio_fifo_drain(p->fifo, have); return false; }
    if (!have || (have < PIECE && !p->eof) || p->still || !sound_room(p->sound)) return false;
    int16_t b[PIECE * 2]; void *to[1] = { b };
    int n = av_audio_fifo_read(p->fifo, to, PIECE);
    if (n <= 0) return false;
    sound_put(p->sound, b, n);
    p->next_sound += av_rescale(n, 1000000, RATE);
    return true;
}

static void run(Play *p) {
    AVPacket *k = av_packet_alloc(); AVFrame *f = av_frame_alloc();
    int still = -1, volume = -1;
    p->next_sound = p->heard_from = p->drop_to = NEVER;
    p->ai = p->vi = -1;
    if (!k || !f || !open_file(p)) { p->state = FAILED; goto end; }
    p->by_wall = !p->sound; p->owed = true;
    set_wall(p, 0);
    p->state = PLAYING;
    while (!p->quit) {
        int64_t to = atomic_exchange(&p->seek, NEVER);
        if (to != NEVER) { jump(p, to); if (p->state == ENDED) p->state = p->still ? PAUSED : PLAYING; }
        if (volume != p->volume) { volume = p->volume; if (p->sound) sound_volume(p->sound, (float)volume / 1000.0f); }
        if (still != p->still) {
            int64_t at = p->at;
            still = p->still;
            if (p->sound) sound_pause(p->sound, still);
            set_wall(p, at);
            if (p->state != ENDED) p->state = still ? PAUSED : PLAYING;
        }
        if (p->state == ENDED) { av_usleep(20000); continue; }
        bool busy = false;
        int have = p->fifo ? av_audio_fifo_size(p->fifo) : 0;
        bool thirsty = p->ai >= 0 && p->sound && have < RATE / 2;
        if (!p->eof && (p->vi < 0 ? thirsty || !p->sound : p->lined < FRAMES || (thirsty && p->lined < MOST_FRAMES))) {
            int r = av_read_frame(p->in, k);
            if (r >= 0) { if (k->stream_index == p->ai || k->stream_index == p->vi) decode(p, k, f, k->stream_index); av_packet_unref(k); }
            else if (r != AVERROR(EAGAIN)) { if (p->ai >= 0) decode(p, NULL, f, p->ai); if (p->vi >= 0) decode(p, NULL, f, p->vi); p->eof = true; }
            busy = true;
        }
        if (feed(p)) busy = p->fed = true;
        // The sound may be shorter than the film, or start with silence nobody wrote down.
        have = p->fifo ? av_audio_fifo_size(p->fifo) : 0;
        if (p->sound && !p->by_wall && !have && p->next_sound == NEVER && (p->eof || p->lined >= MOST_FRAMES)) { p->by_wall = true; set_wall(p, p->at); }
        int64_t at = now_at(p);
        if (p->sound && !p->by_wall && p->eof && !have && at >= p->next_sound) { p->by_wall = true; set_wall(p, p->next_sound); at = p->next_sound; }
        bool done = p->eof && !have && !p->lined && (p->by_wall || p->next_sound == NEVER);
        if (!done || p->sound == NULL || p->vi >= 0) { if (at > p->at) p->at = at; }
        int due = -1;
        while (due + 1 < p->lined && p->when[due + 1] <= p->at) due++;
        if (due < 0 && p->owed && p->lined) due = 0;
        if (due >= 0) {
            show(p, p->line[due]);
            p->owed = false;
            for (int i = 0; i <= due; i++) av_frame_free(&p->line[i]);
            p->lined -= due + 1;
            memmove(p->line, p->line + due + 1, sizeof *p->line * (size_t)p->lined);
            memmove(p->when, p->when + due + 1, sizeof *p->when * (size_t)p->lined);
        }
        if (done && !p->still) { if (p->vi >= 0 && p->film_next > p->at && !p->fed) p->at = p->film_next; if (p->length <= 0 || p->at > p->length) p->length = p->at; p->state = ENDED; }
        if (!busy) av_usleep(p->still ? 15000 : 4000);
    }
end:
    forget_line(p);
    if (p->sound) sound_close(p->sound);
    if (p->fifo) av_audio_fifo_free(p->fifo);
    swr_free(&p->swr); sws_freeContext(p->sws);
    avcodec_free_context(&p->ac); avcodec_free_context(&p->vc);
    avformat_close_input(&p->in);
    av_packet_free(&k); av_frame_free(&f);
}

#ifdef _WIN32
static unsigned __stdcall go(void *p) { run(p); return 0; }
#else
static void *go(void *p) { run(p); return NULL; }
#endif

// ---- what Vein calls

SHARED uint32_t vein_play_version(void) { return 1; }

SHARED void *vein_play_open(const char *path, void *where) {
    Play *p = calloc(1, sizeof *p);
    if (!p) return NULL;
    av_log_set_level(AV_LOG_QUIET);
    p->path = strdup(path); p->where = where; p->state = LOADING; p->volume = 1000; p->seek = NEVER;
    lock_make(&p->lock);
#ifdef _WIN32
    p->thread = (HANDLE)_beginthreadex(NULL, 0, go, p, 0, NULL);
    bool ok = p->thread != NULL;
#else
    bool ok = pthread_create(&p->thread, NULL, go, p) == 0;
#endif
    if (!p->path || !ok) { lock_drop(&p->lock); free(p->path); free(p); return NULL; }
    return p;
}

// Milliseconds. `film` tells whether there is a picture to make room for.
SHARED int32_t vein_play_state(void *h, uint64_t *at, uint64_t *length, int32_t *film) {
    Play *p = h;
    int s = p->state; int64_t a = p->at, n = p->length;
    if (s == ENDED) a = n;
    if (n > 0 && a > n) n = a;
    *at = (uint64_t)(a / 1000); *length = (uint64_t)(n / 1000); *film = p->film;
    return s;
}

// 1 play, 2 pause, 3 go to a time in milliseconds, 4 volume in thousandths: as vein_session_command has them.
SHARED void vein_play_do(void *h, uint32_t what, uint64_t value) {
    Play *p = h;
    if (what == 1) { if (p->state == ENDED) p->seek = 0; p->still = 0; }
    else if (what == 2) p->still = 1;
    else if (what == 3) p->seek = (int64_t)value * 1000;
    else if (what == 4) p->volume = value > 1000 ? 1000 : (int)value;
}

SHARED void vein_play_close(void *h) {
    Play *p = h;
    p->quit = 1;
#ifdef _WIN32
    WaitForSingleObject(p->thread, INFINITE); CloseHandle(p->thread);
#else
    pthread_join(p->thread, NULL);
#endif
    lock_drop(&p->lock);
    free(p->bits); free(p->path); free(p);
}

#ifdef _WIN32
#include "play_win.c"
#elif defined __APPLE__
#include "play_mac.m"
#else
#include "play_none.c"
#endif
