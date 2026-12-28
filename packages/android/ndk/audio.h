// The audio output native streams play through: see audio.c.
#pragma once
#include "ndk.h"

#include <pthread.h>
#include <stdio.h>

/** Fills [buffer] with up to [frames] frames; returns how many it gave (0: none ready). */
typedef int32_t (*MotuAudioPull)(void *context, void *buffer, int32_t frames);

typedef struct MotuAudio {
    jobject track;                       // the app's AudioTrack (global ref)
    int32_t rate, channels, frameBytes, burst, capacity;
    int32_t encoding;                    // Android's AudioFormat encoding of what is written
    MotuAudioPull pull; void *context;   // NULL pull: a pushed stream
    pthread_mutex_t lock;
    pthread_cond_t wake, changed;
    pthread_t thread;
    int playing, closing, dry;
    int32_t xruns;
    int64_t written, tickNs;             // frames handed to the hardware; when it was last advanced
    double played;                       // frames the hardware has played
} MotuAudio;

/** Android's AudioFormat encodings. */
enum { MOTU_PCM_16 = 2, MOTU_PCM_8 = 3, MOTU_PCM_FLOAT = 4, MOTU_PCM_24 = 21, MOTU_PCM_32 = 22 };

/** [api] names who opened it (for the witness); NULL when the app's Android refuses the format. */
MotuAudio *motu_audio_open(const char *api, int32_t rate, int32_t channels, int32_t encoding, int32_t sampleBytes,
                           int32_t burst, int32_t capacity, int32_t lowLatency, MotuAudioPull pull, void *context);
void motu_audio_play(MotuAudio *a);
void motu_audio_pause(MotuAudio *a);
void motu_audio_flush(MotuAudio *a);
/** [drain]: what was written plays out first. */
void motu_audio_stop(MotuAudio *a, int drain);
/** A pushed stream's write: up to [frames], waiting up to [timeoutNs] for room; returns the frames taken. */
int64_t motu_audio_push(MotuAudio *a, const void *data, int32_t frames, int64_t timeoutNs);
void motu_audio_volume(MotuAudio *a, float left, float right);
void motu_audio_position(MotuAudio *a, int64_t *played, int64_t *written, int64_t *atNs, int32_t *xruns);
void motu_audio_close(MotuAudio *a);
/**
 * Where else a stream's PCM goes, as it is handed to the AudioTrack: for a platform that plays it itself (a browser page,
 * whose renderer has no sound device). [frames] 0 with no data: the stream is closing. Nonzero: it played the samples, and the
 * AudioTrack is not given them (its Java side would hold the stream's thread at each of the JVM's collections). NULL (the
 * default): nowhere else.
 */
extern int (*motu_audio_sink)(const MotuAudio *a, const void *data, int32_t frames);
/** What a native audio API asked for that motu does not answer: on the app's log and in motu's audio witness. */
void motu_audio_refused(const char *api, const char *what);

/** MOTU_AUDIO_TRACE=1: each step of the native audio APIs on the app's log (tag motu-audio). */
int motu_audio_tracing(void);
#define AUDIO_TRACE(...) do { if (motu_audio_tracing()) { char trace_[300]; snprintf(trace_, sizeof trace_, __VA_ARGS__); \
    motu_log(3 /* DEBUG */, "motu-audio", trace_); } } while (0)
