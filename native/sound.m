// Plays the game's sounds: a small mixer inside an AVAudioEngine source node.
#import <AVFoundation/AVFoundation.h>
#include <math.h>
#include <stdatomic.h>

enum { CLIPS = 32, VOICES = 24, QUEUE = 64 };

typedef struct { float *lr; uint32_t frames; } Clip;
typedef struct { uint32_t clip; float gain, pan, rate; } Cue;
typedef struct { Cue cue; double at; bool on; uint64_t born; } Voice;

typedef struct {
    Clip clips[CLIPS];
    Voice voices[VOICES];
    Cue queue[QUEUE];
    _Atomic uint32_t head, tail;           // the game writes at head, the audio thread reads at tail
    _Atomic float volume, roll_gain, roll_rate;
    float volume_now, roll_now;
    double roll_at;
    uint32_t roll_clip;
    uint64_t born;
} Mixer;

// Reads a clip between samples; at must be inside it.
static inline float tap(const Clip *c, double at, int ch) {
    uint32_t i = (uint32_t)at, j = i + 1 < c->frames ? i + 1 : 0;
    float t = (float)(at - i);
    return c->lr[i * 2 + ch] * (1 - t) + c->lr[j * 2 + ch] * t;
}

static void mix(Mixer *m, uint32_t n, float *l, float *r) {
    uint32_t tail = atomic_load_explicit(&m->tail, memory_order_relaxed), head = atomic_load_explicit(&m->head, memory_order_acquire);
    for (; tail != head; tail++) {
        Voice *v = &m->voices[0];
        for (int i = 0; i < VOICES; i++) {
            if (!m->voices[i].on) { v = &m->voices[i]; break; }
            if (m->voices[i].born < v->born) v = &m->voices[i];
        }
        *v = (Voice){.cue = m->queue[tail % QUEUE], .on = true, .born = ++m->born};
    }
    atomic_store_explicit(&m->tail, tail, memory_order_release);
    memset(l, 0, n * sizeof(float));
    memset(r, 0, n * sizeof(float));
    for (int i = 0; i < VOICES; i++) {
        Voice *v = &m->voices[i];
        if (!v->on) continue;
        const Clip *c = &m->clips[v->cue.clip];
        float gl = v->cue.gain * fminf(1, 1 - v->cue.pan), gr = v->cue.gain * fminf(1, 1 + v->cue.pan);
        for (uint32_t k = 0; k < n; k++) {
            if (v->at >= c->frames - 1) { v->on = false; break; }
            l[k] += tap(c, v->at, 0) * gl;
            r[k] += tap(c, v->at, 1) * gr;
            v->at += v->cue.rate;
        }
    }
    const Clip *roll = &m->clips[m->roll_clip];
    float roll_to = atomic_load(&m->roll_gain), rate = atomic_load(&m->roll_rate), volume = atomic_load(&m->volume);
    for (uint32_t k = 0; k < n; k++) {
        m->roll_now += (roll_to - m->roll_now) * 0.0008f;
        m->volume_now += (volume - m->volume_now) * 0.002f;
        if (roll->frames && m->roll_now > 1e-5f) {
            l[k] += tap(roll, m->roll_at, 0) * m->roll_now;
            r[k] += tap(roll, m->roll_at, 1) * m->roll_now;
            m->roll_at += rate;
            if (m->roll_at >= roll->frames) m->roll_at -= roll->frames;
        }
        l[k] = tanhf(l[k] * m->volume_now);
        r[k] = tanhf(r[k] * m->volume_now);
    }
}

@interface NovaSound : NSObject {
@public
    AVAudioEngine *engine;
    Mixer *mixer;
    id observer;
}
@end
@implementation NovaSound
- (void)dealloc {
    if (observer) [NSNotificationCenter.defaultCenter removeObserver:observer];
    [engine stop];
    engine = nil;
    for (int i = 0; i < CLIPS; i++) free(mixer->clips[i].lr);
    free(mixer);
}
@end

static NovaSound *sound_of(uint64_t h) { return (__bridge NovaSound *)(void *)(uintptr_t)h; }

uint64_t nova_sound_open(void) {
    NovaSound *s = [NovaSound new];
    s->mixer = calloc(1, sizeof(Mixer));
    atomic_store(&s->mixer->volume, 1);
    atomic_store(&s->mixer->roll_rate, 1);
    return (uint64_t)(uintptr_t)CFBridgingRetain(s);
}

/// Adds a 48 kHz stereo clip. Every clip must be added before nova_sound_start.
uint64_t nova_sound_load(uint64_t h, uint64_t id, const float *lr, size_t len) {
    NovaSound *s = sound_of(h);
    if (!s || s->engine || id >= CLIPS || len < 4) return 0;
    float *copy = malloc(len * sizeof(float));
    if (!copy) return 0;
    memcpy(copy, lr, len * sizeof(float));
    free(s->mixer->clips[id].lr);
    s->mixer->clips[id] = (Clip){copy, (uint32_t)(len / 2)};
    return 1;
}

/// Starts playback; `roll` is the clip that loops while the ball rolls. Returns 0 without a sound device.
uint64_t nova_sound_start(uint64_t h, uint64_t roll) {
    NovaSound *s = sound_of(h);
    if (!s || s->engine || roll >= CLIPS) return 0;
    @autoreleasepool {
        Mixer *m = s->mixer;
        m->roll_clip = (uint32_t)roll;
        AVAudioEngine *engine = [AVAudioEngine new];
        AVAudioFormat *f = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:2];
        AVAudioSourceNode *node = [[AVAudioSourceNode alloc] initWithFormat:f renderBlock:^OSStatus(BOOL *, const AudioTimeStamp *, AVAudioFrameCount n, AudioBufferList *out) {
            mix(m, n, out->mBuffers[0].mData, out->mBuffers[1].mData);
            return noErr;
        }];
        [engine attachNode:node];
        [engine connect:node to:engine.mainMixerNode format:f];
        NSError *err = nil;
        if (![engine startAndReturnError:&err]) return 0;
        s->engine = engine;
        // Plugging in headphones stops the engine, so start it again on the new device.
        __weak AVAudioEngine *weak = engine;
        s->observer = [NSNotificationCenter.defaultCenter addObserverForName:AVAudioEngineConfigurationChangeNotification object:engine queue:nil usingBlock:^(NSNotification *) { [weak startAndReturnError:nil]; }];
        return 1;
    }
}

void nova_sound_play(uint64_t h, uint64_t id, float gain, float pan, float rate) {
    NovaSound *s = sound_of(h);
    if (!s || id >= CLIPS || !s->mixer->clips[id].frames) return;
    Mixer *m = s->mixer;
    uint32_t head = atomic_load_explicit(&m->head, memory_order_relaxed);
    if (head - atomic_load_explicit(&m->tail, memory_order_acquire) >= QUEUE) return;
    m->queue[head % QUEUE] = (Cue){(uint32_t)id, gain, pan, rate};
    atomic_store_explicit(&m->head, head + 1, memory_order_release);
}

void nova_sound_roll(uint64_t h, float gain, float rate) {
    NovaSound *s = sound_of(h);
    if (s) { atomic_store(&s->mixer->roll_gain, gain); atomic_store(&s->mixer->roll_rate, rate); }
}

void nova_sound_volume(uint64_t h, float volume) { NovaSound *s = sound_of(h); if (s) atomic_store(&s->mixer->volume, volume); }

/// Mixes n frames into `out` without a sound device, for tests.
uint64_t nova_sound_render(uint64_t h, float *out, size_t len) {
    NovaSound *s = sound_of(h);
    if (!s || s->engine) return 0;
    float l[256], r[256];
    for (size_t at = 0; at + 512 <= len; at += 512) {
        mix(s->mixer, 256, l, r);
        for (int k = 0; k < 256; k++) { out[at + k * 2] = l[k]; out[at + k * 2 + 1] = r[k]; }
    }
    return 1;
}

void nova_sound_close(uint64_t h) { if (h) CFBridgingRelease((void *)(uintptr_t)h); }
