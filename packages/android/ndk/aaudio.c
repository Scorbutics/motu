// AAudio (libaaudio): output streams on the app's own AudioTrack, through audio.c — as Android's AAudio runs
// on an AudioTrack when it does not use MMAP. A data callback is pulled on the stream's thread, burst by
// burst, as the hardware makes room; AAudioStream_write blocks for room as a device's does.
//
// Not answered yet: INPUT streams (the microphone). Opening one fails with AAUDIO_ERROR_UNAVAILABLE, which is
// how a device without a usable input answers, and says so on the app's log and in motu's witness.
#include "audio.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum {
    OK = 0, ERROR_DISCONNECTED = -899, ERROR_ILLEGAL_ARGUMENT = -898, ERROR_INTERNAL = -896, ERROR_INVALID_STATE = -895,
    ERROR_INVALID_HANDLE = -892, ERROR_UNIMPLEMENTED = -890, ERROR_UNAVAILABLE = -889, ERROR_NO_FREE_HANDLES = -888,
    ERROR_NO_MEMORY = -887, ERROR_NULL = -886, ERROR_TIMEOUT = -885, ERROR_WOULD_BLOCK = -884, ERROR_INVALID_FORMAT = -883,
    ERROR_OUT_OF_RANGE = -882, ERROR_NO_SERVICE = -881, ERROR_INVALID_RATE = -880,
};
enum { FORMAT_UNSPECIFIED = 0, FORMAT_I16 = 1, FORMAT_FLOAT = 2, FORMAT_I24_PACKED = 3, FORMAT_I32 = 4 };
enum {
    STATE_UNINITIALIZED = 0, STATE_UNKNOWN, STATE_OPEN, STATE_STARTING, STATE_STARTED, STATE_PAUSING, STATE_PAUSED,
    STATE_FLUSHING, STATE_FLUSHED, STATE_STOPPING, STATE_STOPPED, STATE_CLOSING, STATE_CLOSED, STATE_DISCONNECTED,
};
enum { DIRECTION_OUTPUT = 0, DIRECTION_INPUT = 1 };
enum { SHARING_EXCLUSIVE = 0, SHARING_SHARED = 1 };
enum { PERFORMANCE_NONE = 10, PERFORMANCE_POWER_SAVING = 11, PERFORMANCE_LOW_LATENCY = 12 };
enum { CALLBACK_CONTINUE = 0, CALLBACK_STOP = 1 };
enum { SESSION_NONE = -1, SESSION_ALLOCATE = 0 };

typedef struct AAudioStream AAudioStream;
typedef int32_t (*DataCallback)(AAudioStream *stream, void *userData, void *audioData, int32_t numFrames);
typedef void (*ErrorCallback)(AAudioStream *stream, void *userData, int32_t error);

typedef struct AAudioStreamBuilder {
    int32_t deviceId, rate, channels, channelMask, format, sharing, direction, capacity, performance;
    int32_t usage, contentType, inputPreset, sessionId, capturePolicy, spatialization;
    int privacySensitive, contentSpatialized;
    int32_t framesPerCallback;
    DataCallback data; void *dataUser;
    ErrorCallback error; void *errorUser;
} AAudioStreamBuilder;

struct AAudioStream {
    AAudioStreamBuilder b;     // the values the stream got, every unspecified one resolved
    int32_t sampleBytes, maxCapacity;
    MotuAudio *out;
    pthread_mutex_t lock;
    pthread_cond_t changed;
    int32_t state;
};

static int32_t mmapPolicy = 2; // AAUDIO_POLICY_AUTO
static int32_t sessions = 1024;

int32_t AAudio_createStreamBuilder(AAudioStreamBuilder **builder) {
    if (!builder) return ERROR_NULL;
    AAudioStreamBuilder *b = calloc(1, sizeof *b);
    if (!b) return ERROR_NO_MEMORY;
    b->sharing = SHARING_SHARED; b->performance = PERFORMANCE_NONE; b->usage = 1 /* MEDIA */; b->contentType = 2 /* MUSIC */;
    b->inputPreset = 6 /* VOICE_RECOGNITION */; b->sessionId = SESSION_NONE; b->capturePolicy = 1 /* ALL */;
    b->spatialization = 1 /* AUTO */;
    *builder = b;
    return OK;
}

#define SETTER(field, name) void AAudioStreamBuilder_##name(AAudioStreamBuilder *b, int32_t v) { b->field = v; }
SETTER(deviceId, setDeviceId) SETTER(rate, setSampleRate) SETTER(channels, setChannelCount) SETTER(channels, setSamplesPerFrame)
SETTER(format, setFormat) SETTER(sharing, setSharingMode) SETTER(direction, setDirection) SETTER(capacity, setBufferCapacityInFrames)
SETTER(performance, setPerformanceMode) SETTER(usage, setUsage) SETTER(contentType, setContentType) SETTER(inputPreset, setInputPreset)
SETTER(sessionId, setSessionId) SETTER(capturePolicy, setAllowedCapturePolicy) SETTER(framesPerCallback, setFramesPerDataCallback)
SETTER(spatialization, setSpatializationBehavior)
void AAudioStreamBuilder_setChannelMask(AAudioStreamBuilder *b, uint32_t mask) { b->channelMask = (int32_t)mask; b->channels = __builtin_popcount(mask); }
void AAudioStreamBuilder_setPrivacySensitive(AAudioStreamBuilder *b, int v) { b->privacySensitive = v; }
void AAudioStreamBuilder_setIsContentSpatialized(AAudioStreamBuilder *b, int v) { b->contentSpatialized = v; }
void AAudioStreamBuilder_setPackageName(AAudioStreamBuilder *b, const char *name) { (void)b; (void)name; }
void AAudioStreamBuilder_setAttributionTag(AAudioStreamBuilder *b, const char *tag) { (void)b; (void)tag; }
void AAudioStreamBuilder_setDataCallback(AAudioStreamBuilder *b, DataCallback cb, void *user) { b->data = cb; b->dataUser = user; }
void AAudioStreamBuilder_setErrorCallback(AAudioStreamBuilder *b, ErrorCallback cb, void *user) { b->error = cb; b->errorUser = user; }
int32_t AAudioStreamBuilder_delete(AAudioStreamBuilder *b) { free(b); return OK; }

static void setState(AAudioStream *s, int32_t state) {
    pthread_mutex_lock(&s->lock);
    s->state = state;
    pthread_cond_broadcast(&s->changed);
    pthread_mutex_unlock(&s->lock);
}

/** The data callback, asked for a burst on the stream's thread. STOP ends the stream as AAudio does. */
static int32_t pull(void *context, void *buffer, int32_t frames) {
    AAudioStream *s = context;
    if (s->b.data(s, s->b.dataUser, buffer, frames) == CALLBACK_STOP) {
        // Played out, then stopped — from this thread, where requestStop may not be called.
        setState(s, STATE_STOPPED);
        pthread_mutex_lock(&s->out->lock);
        s->out->playing = 0;
        pthread_mutex_unlock(&s->out->lock);
    }
    return frames;
}

int32_t AAudioStreamBuilder_openStream(AAudioStreamBuilder *builder, AAudioStream **out) {
    if (!builder || !out) return ERROR_NULL;
    *out = NULL;
    if (builder->direction == DIRECTION_INPUT) {
        motu_audio_refused("AAudio", "the app opened an INPUT stream (the microphone): motu does not answer audio input yet");
        return ERROR_UNAVAILABLE;
    }
    AAudioStreamBuilder b = *builder;
    if (b.rate == 0) b.rate = 48000;
    if (b.rate < 8000 || b.rate > 192000) return ERROR_INVALID_RATE;
    if (b.channels == 0) b.channels = 2;
    if (b.channels < 1 || b.channels > 8) return ERROR_OUT_OF_RANGE;
    if (b.channelMask == 0) b.channelMask = b.channels == 1 ? 1 : b.channels == 2 ? 3 : 0;
    if (b.format == FORMAT_UNSPECIFIED) b.format = FORMAT_FLOAT;
    int32_t encoding, bytes;
    switch (b.format) {
    case FORMAT_I16: encoding = MOTU_PCM_16; bytes = 2; break;
    case FORMAT_FLOAT: encoding = MOTU_PCM_FLOAT; bytes = 4; break;
    case FORMAT_I24_PACKED: encoding = MOTU_PCM_24; bytes = 3; break;
    case FORMAT_I32: encoding = MOTU_PCM_32; bytes = 4; break;
    default: return ERROR_INVALID_FORMAT;
    }
    b.sharing = SHARING_SHARED; // EXCLUSIVE is MMAP's; a stream that cannot have it is given SHARED, as on a device
    if (b.sessionId == SESSION_ALLOCATE) b.sessionId = __atomic_add_fetch(&sessions, 1, __ATOMIC_SEQ_CST);
    int lowLatency = b.performance == PERFORMANCE_LOW_LATENCY;
    int32_t burst = b.framesPerCallback > 0 ? b.framesPerCallback : lowLatency ? b.rate / 250 : b.rate / 100;
    AAudioStream *s = calloc(1, sizeof *s);
    if (!s) return ERROR_NO_MEMORY;
    s->sampleBytes = bytes;
    s->maxCapacity = b.capacity > burst * 2 ? b.capacity : burst * 8;
    b.capacity = s->maxCapacity;
    s->b = b;
    pthread_mutex_init(&s->lock, NULL);
    pthread_cond_init(&s->changed, NULL);
    s->out = motu_audio_open("AAudio", b.rate, b.channels, encoding, bytes, burst, burst * 2, lowLatency, b.data ? pull : NULL, s);
    if (!s->out) { free(s); return ERROR_UNAVAILABLE; }
    s->state = STATE_OPEN;
    *out = s;
    return OK;
}

int32_t AAudioStream_requestStart(AAudioStream *s) {
    if (s->state == STATE_CLOSED) return ERROR_INVALID_STATE;
    motu_audio_play(s->out);
    setState(s, STATE_STARTED);
    return OK;
}
int32_t AAudioStream_requestPause(AAudioStream *s) {
    if (s->state != STATE_STARTED && s->state != STATE_STARTING) return s->state == STATE_PAUSED ? OK : ERROR_INVALID_STATE;
    motu_audio_pause(s->out);
    setState(s, STATE_PAUSED);
    return OK;
}
int32_t AAudioStream_requestFlush(AAudioStream *s) {
    if (s->state != STATE_PAUSED && s->state != STATE_OPEN && s->state != STATE_STOPPED && s->state != STATE_FLUSHED) return ERROR_INVALID_STATE;
    motu_audio_flush(s->out);
    setState(s, STATE_FLUSHED);
    return OK;
}
int32_t AAudioStream_requestStop(AAudioStream *s) {
    if (s->state == STATE_CLOSED) return ERROR_INVALID_STATE;
    motu_audio_stop(s->out, !s->b.data);
    setState(s, STATE_STOPPED);
    return OK;
}
int32_t AAudioStream_release(AAudioStream *s) {
    if (s->state == STATE_CLOSED || s->state == STATE_CLOSING) return ERROR_INVALID_STATE;
    if (s->state == STATE_STARTED) motu_audio_stop(s->out, 0);
    setState(s, STATE_CLOSING);
    return OK;
}
int32_t AAudioStream_close(AAudioStream *s) {
    if (!s) return ERROR_NULL;
    motu_audio_close(s->out);
    pthread_mutex_destroy(&s->lock);
    pthread_cond_destroy(&s->changed);
    free(s);
    return OK;
}

int32_t AAudioStream_getState(AAudioStream *s) { return s->state; }

int32_t AAudioStream_waitForStateChange(AAudioStream *s, int32_t inputState, int32_t *nextState, int64_t timeoutNanos) {
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += timeoutNanos / 1000000000;
    until.tv_nsec += timeoutNanos % 1000000000;
    until.tv_sec += until.tv_nsec / 1000000000; until.tv_nsec %= 1000000000;
    pthread_mutex_lock(&s->lock);
    int timedOut = 0;
    while (s->state == inputState && !timedOut) timedOut = pthread_cond_timedwait(&s->changed, &s->lock, &until) != 0;
    int32_t state = s->state;
    pthread_mutex_unlock(&s->lock);
    if (nextState) *nextState = state;
    return state == inputState ? ERROR_TIMEOUT : OK;
}

int32_t AAudioStream_write(AAudioStream *s, const void *buffer, int32_t numFrames, int64_t timeoutNanoseconds) {
    if (!buffer) return ERROR_NULL;
    if (s->b.data) return ERROR_INVALID_STATE; // a callback stream is fed by its callback only
    if (s->state == STATE_CLOSED || s->state == STATE_CLOSING || s->state == STATE_DISCONNECTED) return ERROR_INVALID_STATE;
    if (numFrames < 0) return ERROR_ILLEGAL_ARGUMENT;
    return (int32_t)motu_audio_push(s->out, buffer, numFrames, timeoutNanoseconds);
}

int32_t AAudioStream_read(AAudioStream *s, void *buffer, int32_t numFrames, int64_t timeoutNanoseconds) {
    (void)s; (void)buffer; (void)numFrames; (void)timeoutNanoseconds;
    return ERROR_UNIMPLEMENTED; // only an input stream reads, and none opens here
}

int32_t AAudioStream_setBufferSizeInFrames(AAudioStream *s, int32_t frames) {
    int32_t burst = s->out->burst;
    if (frames < burst) frames = burst;
    if (frames > s->maxCapacity) frames = s->maxCapacity;
    frames = (frames + burst - 1) / burst * burst; // whole bursts, as AAudio rounds it
    if (frames > s->maxCapacity) frames -= burst;
    pthread_mutex_lock(&s->out->lock);
    s->out->capacity = frames;
    pthread_mutex_unlock(&s->out->lock);
    return frames;
}
int32_t AAudioStream_getBufferSizeInFrames(AAudioStream *s) { return s->out->capacity; }
int32_t AAudioStream_getBufferCapacityInFrames(AAudioStream *s) { return s->maxCapacity; }
int32_t AAudioStream_getFramesPerBurst(AAudioStream *s) { return s->out->burst; }
int32_t AAudioStream_getFramesPerDataCallback(AAudioStream *s) { return s->b.framesPerCallback; }
int32_t AAudioStream_getXRunCount(AAudioStream *s) { int32_t x; motu_audio_position(s->out, NULL, NULL, NULL, &x); return x; }
int32_t AAudioStream_getSampleRate(AAudioStream *s) { return s->b.rate; }
int32_t AAudioStream_getHardwareSampleRate(AAudioStream *s) { return s->b.rate; }
int32_t AAudioStream_getChannelCount(AAudioStream *s) { return s->b.channels; }
int32_t AAudioStream_getHardwareChannelCount(AAudioStream *s) { return s->b.channels; }
int32_t AAudioStream_getSamplesPerFrame(AAudioStream *s) { return s->b.channels; }
uint32_t AAudioStream_getChannelMask(AAudioStream *s) { return (uint32_t)s->b.channelMask; }
int32_t AAudioStream_getDeviceId(AAudioStream *s) { return s->b.deviceId ? s->b.deviceId : 2; /* the speaker */ }
int32_t AAudioStream_getFormat(AAudioStream *s) { return s->b.format; }
int32_t AAudioStream_getHardwareFormat(AAudioStream *s) { return s->b.format; }
int32_t AAudioStream_getSharingMode(AAudioStream *s) { return s->b.sharing; }
int32_t AAudioStream_getPerformanceMode(AAudioStream *s) { return s->b.performance; }
int32_t AAudioStream_getDirection(AAudioStream *s) { return s->b.direction; }
int32_t AAudioStream_getSessionId(AAudioStream *s) { return s->b.sessionId; }
int32_t AAudioStream_getUsage(AAudioStream *s) { return s->b.usage; }
int32_t AAudioStream_getContentType(AAudioStream *s) { return s->b.contentType; }
int32_t AAudioStream_getInputPreset(AAudioStream *s) { return s->b.inputPreset; }
int32_t AAudioStream_getAllowedCapturePolicy(AAudioStream *s) { return s->b.capturePolicy; }
int32_t AAudioStream_getSpatializationBehavior(AAudioStream *s) { return s->b.spatialization; }
int AAudioStream_isPrivacySensitive(AAudioStream *s) { return s->b.privacySensitive; }
int AAudioStream_isContentSpatialized(AAudioStream *s) { return s->b.contentSpatialized; }
int AAudioStream_isMMapUsed(AAudioStream *s) { (void)s; return 0; }
int64_t AAudioStream_getFramesWritten(AAudioStream *s) { int64_t w; motu_audio_position(s->out, NULL, &w, NULL, NULL); return w; }
int64_t AAudioStream_getFramesRead(AAudioStream *s) { int64_t p; motu_audio_position(s->out, &p, NULL, NULL, NULL); return p; }

/** Where the hardware is: the frame playing now and when, on the clock asked for. Only while started. */
int32_t AAudioStream_getTimestamp(AAudioStream *s, clockid_t clockid, int64_t *framePosition, int64_t *timeNanoseconds) {
    if (s->state != STATE_STARTED) return ERROR_INVALID_STATE;
    int64_t played, at;
    motu_audio_position(s->out, &played, NULL, &at, NULL);
    if (clockid != CLOCK_MONOTONIC) {
        struct timespec m, o;
        clock_gettime(CLOCK_MONOTONIC, &m); clock_gettime(clockid, &o);
        at += ((int64_t)o.tv_sec - m.tv_sec) * 1000000000 + (o.tv_nsec - m.tv_nsec);
    }
    if (framePosition) *framePosition = played;
    if (timeNanoseconds) *timeNanoseconds = at;
    return OK;
}

int32_t AAudio_getMMapPolicy(void) { return mmapPolicy; }
int32_t AAudio_setMMapPolicy(int32_t policy) { mmapPolicy = policy; return OK; }

const char *AAudio_convertResultToText(int32_t r) {
    switch (r) {
    case OK: return "AAUDIO_OK";
    case ERROR_DISCONNECTED: return "AAUDIO_ERROR_DISCONNECTED";
    case ERROR_ILLEGAL_ARGUMENT: return "AAUDIO_ERROR_ILLEGAL_ARGUMENT";
    case ERROR_INTERNAL: return "AAUDIO_ERROR_INTERNAL";
    case ERROR_INVALID_STATE: return "AAUDIO_ERROR_INVALID_STATE";
    case ERROR_INVALID_HANDLE: return "AAUDIO_ERROR_INVALID_HANDLE";
    case ERROR_UNIMPLEMENTED: return "AAUDIO_ERROR_UNIMPLEMENTED";
    case ERROR_UNAVAILABLE: return "AAUDIO_ERROR_UNAVAILABLE";
    case ERROR_NO_FREE_HANDLES: return "AAUDIO_ERROR_NO_FREE_HANDLES";
    case ERROR_NO_MEMORY: return "AAUDIO_ERROR_NO_MEMORY";
    case ERROR_NULL: return "AAUDIO_ERROR_NULL";
    case ERROR_TIMEOUT: return "AAUDIO_ERROR_TIMEOUT";
    case ERROR_WOULD_BLOCK: return "AAUDIO_ERROR_WOULD_BLOCK";
    case ERROR_INVALID_FORMAT: return "AAUDIO_ERROR_INVALID_FORMAT";
    case ERROR_OUT_OF_RANGE: return "AAUDIO_ERROR_OUT_OF_RANGE";
    case ERROR_NO_SERVICE: return "AAUDIO_ERROR_NO_SERVICE";
    case ERROR_INVALID_RATE: return "AAUDIO_ERROR_INVALID_RATE";
    default: return "Unrecognized AAudio error.";
    }
}

const char *AAudio_convertStreamStateToText(int32_t s) {
    static const char *names[] = { "AAUDIO_STREAM_STATE_UNINITIALIZED", "AAUDIO_STREAM_STATE_UNKNOWN", "AAUDIO_STREAM_STATE_OPEN",
        "AAUDIO_STREAM_STATE_STARTING", "AAUDIO_STREAM_STATE_STARTED", "AAUDIO_STREAM_STATE_PAUSING", "AAUDIO_STREAM_STATE_PAUSED",
        "AAUDIO_STREAM_STATE_FLUSHING", "AAUDIO_STREAM_STATE_FLUSHED", "AAUDIO_STREAM_STATE_STOPPING", "AAUDIO_STREAM_STATE_STOPPED",
        "AAUDIO_STREAM_STATE_CLOSING", "AAUDIO_STREAM_STATE_CLOSED", "AAUDIO_STREAM_STATE_DISCONNECTED" };
    return s >= 0 && s <= STATE_DISCONNECTED ? names[s] : "Unrecognized AAudio state.";
}

NDK_EXPORT(AAudio_createStreamBuilder) NDK_EXPORT(AAudioStreamBuilder_openStream) NDK_EXPORT(AAudioStreamBuilder_delete)
NDK_EXPORT(AAudioStreamBuilder_setDeviceId) NDK_EXPORT(AAudioStreamBuilder_setSampleRate) NDK_EXPORT(AAudioStreamBuilder_setChannelCount)
NDK_EXPORT(AAudioStreamBuilder_setSamplesPerFrame) NDK_EXPORT(AAudioStreamBuilder_setFormat) NDK_EXPORT(AAudioStreamBuilder_setSharingMode)
NDK_EXPORT(AAudioStreamBuilder_setDirection) NDK_EXPORT(AAudioStreamBuilder_setBufferCapacityInFrames)
NDK_EXPORT(AAudioStreamBuilder_setPerformanceMode) NDK_EXPORT(AAudioStreamBuilder_setUsage) NDK_EXPORT(AAudioStreamBuilder_setContentType)
NDK_EXPORT(AAudioStreamBuilder_setInputPreset) NDK_EXPORT(AAudioStreamBuilder_setSessionId) NDK_EXPORT(AAudioStreamBuilder_setAllowedCapturePolicy)
NDK_EXPORT(AAudioStreamBuilder_setFramesPerDataCallback) NDK_EXPORT(AAudioStreamBuilder_setSpatializationBehavior)
NDK_EXPORT(AAudioStreamBuilder_setChannelMask) NDK_EXPORT(AAudioStreamBuilder_setPrivacySensitive)
NDK_EXPORT(AAudioStreamBuilder_setIsContentSpatialized) NDK_EXPORT(AAudioStreamBuilder_setPackageName)
NDK_EXPORT(AAudioStreamBuilder_setAttributionTag) NDK_EXPORT(AAudioStreamBuilder_setDataCallback) NDK_EXPORT(AAudioStreamBuilder_setErrorCallback)
NDK_EXPORT(AAudioStream_requestStart) NDK_EXPORT(AAudioStream_requestPause) NDK_EXPORT(AAudioStream_requestFlush)
NDK_EXPORT(AAudioStream_requestStop) NDK_EXPORT(AAudioStream_release) NDK_EXPORT(AAudioStream_close)
NDK_EXPORT(AAudioStream_getState) NDK_EXPORT(AAudioStream_waitForStateChange) NDK_EXPORT(AAudioStream_write) NDK_EXPORT(AAudioStream_read)
NDK_EXPORT(AAudioStream_setBufferSizeInFrames) NDK_EXPORT(AAudioStream_getBufferSizeInFrames) NDK_EXPORT(AAudioStream_getBufferCapacityInFrames)
NDK_EXPORT(AAudioStream_getFramesPerBurst) NDK_EXPORT(AAudioStream_getFramesPerDataCallback) NDK_EXPORT(AAudioStream_getXRunCount)
NDK_EXPORT(AAudioStream_getSampleRate) NDK_EXPORT(AAudioStream_getHardwareSampleRate) NDK_EXPORT(AAudioStream_getChannelCount)
NDK_EXPORT(AAudioStream_getHardwareChannelCount) NDK_EXPORT(AAudioStream_getSamplesPerFrame) NDK_EXPORT(AAudioStream_getChannelMask)
NDK_EXPORT(AAudioStream_getDeviceId) NDK_EXPORT(AAudioStream_getFormat) NDK_EXPORT(AAudioStream_getHardwareFormat)
NDK_EXPORT(AAudioStream_getSharingMode) NDK_EXPORT(AAudioStream_getPerformanceMode) NDK_EXPORT(AAudioStream_getDirection)
NDK_EXPORT(AAudioStream_getSessionId) NDK_EXPORT(AAudioStream_getUsage) NDK_EXPORT(AAudioStream_getContentType)
NDK_EXPORT(AAudioStream_getInputPreset) NDK_EXPORT(AAudioStream_getAllowedCapturePolicy) NDK_EXPORT(AAudioStream_getSpatializationBehavior)
NDK_EXPORT(AAudioStream_isPrivacySensitive) NDK_EXPORT(AAudioStream_isContentSpatialized) NDK_EXPORT(AAudioStream_isMMapUsed)
NDK_EXPORT(AAudioStream_getFramesWritten) NDK_EXPORT(AAudioStream_getFramesRead) NDK_EXPORT(AAudioStream_getTimestamp)
NDK_EXPORT(AAudio_getMMapPolicy) NDK_EXPORT(AAudio_setMMapPolicy)
NDK_EXPORT(AAudio_convertResultToText) NDK_EXPORT(AAudio_convertStreamStateToText)
