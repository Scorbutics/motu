// The audio output under OpenSL ES and AAudio, as on Android: an android.media.AudioTrack of the app's own
// Android (Ndk.audioOpen), which every native stream writes its PCM to. What the app plays therefore reaches
// whatever listens to the app's AudioTracks — motu's audio witness among them.
//
// The one thing an AudioTrack here does not do is take time: Robolectric's write() returns at once, where a
// device's drains at the hardware's rate. So each stream keeps the device's clock itself: a hardware buffer
// of [capacity] frames that plays out at [rate] frames per second of real time (CLOCK_MONOTONIC, the clock a
// DAC keeps), stalling when it runs dry (an underrun, counted). A stream either PULLS (a data callback, a
// buffer queue: asked for [burst] frames whenever that much room has opened, on the stream's own thread) or
// is PUSHED (a blocking write, which waits for room).
#include "audio.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

int motu_audio_tracing(void) {
    static int on = -1;
    if (on < 0) { const char *v = getenv("MOTU_AUDIO_TRACE"); on = v && *v && *v != '0'; }
    return on;
}

int (*motu_audio_sink)(const MotuAudio *a, const void *data, int32_t frames);

static int64_t nowNs(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (int64_t)t.tv_sec * 1000000000 + t.tv_nsec; }

/** Advances the hardware: what has played since the last look, up to what was written. Called locked. */
static void tick(MotuAudio *a) {
    int64_t now = nowNs();
    if (a->playing) {
        double can = (double)(now - a->tickNs) * a->rate / 1e9;
        double have = (double)a->written - a->played;
        if (can > have) {
            if (!a->dry && a->written > 0) a->xruns++; // ran dry: the device plays silence and its position stalls
            a->dry = 1;
            a->played = (double)a->written;
        } else { a->played += can; a->dry = 0; }
    }
    a->tickNs = now;
    pthread_cond_broadcast(&a->changed);
}

static int64_t room(MotuAudio *a) { return a->capacity - (a->written - (int64_t)a->played); }

/** Hands [frames] frames to the AudioTrack (Ndk.audioWrite), through a direct buffer over them. */
static void toTrack(MotuAudio *a, const void *data, int32_t frames) {
    if (motu_audio_sink && frames > 0 && motu_audio_sink(a, data, frames)) return;
    JNIEnv *env = motu_env();
    if (!env || frames <= 0) return;
    static jmethodID m;
    if (!m) m = motu_static(env, "audioWrite", "(Ljava/lang/Object;Ljava/nio/ByteBuffer;)V");
    jobject buffer = (*env)->NewDirectByteBuffer(env, (void *)data, (jlong)frames * a->frameBytes);
    if (m && buffer) (*env)->CallStaticVoidMethod(env, motu_ndk(), m, a->track, buffer);
    if (buffer) (*env)->DeleteLocalRef(env, buffer);
    motu_failed(env);
}

static void trackCall(MotuAudio *a, const char *method) {
    JNIEnv *env = motu_env();
    if (!env || !a->track) return;
    jmethodID m = motu_static(env, method, "(Ljava/lang/Object;)V");
    if (m) (*env)->CallStaticVoidMethod(env, motu_ndk(), m, a->track);
    motu_failed(env);
}

static void *pump(void *arg) {
    MotuAudio *a = arg;
    AUDIO_TRACE("stream %p: its thread runs (%d Hz, burst %d, buffer %d)", (void *)a, a->rate, a->burst, a->capacity);
    int pulls = 0;
    void *burst = malloc((size_t)a->burst * a->frameBytes);
    pthread_mutex_lock(&a->lock);
    while (!a->closing) {
        tick(a);
        // Fill every burst of room, as a device's audio thread asks for the next one when there is space.
        while (a->playing && a->pull && !a->closing && room(a) >= a->burst) {
            int32_t asked = a->burst;
            pthread_mutex_unlock(&a->lock);
            if (pulls < 3) AUDIO_TRACE("stream %p: asks the app for %d frames", (void *)a, asked);
            int32_t got = a->pull(a->context, burst, asked);
            if (pulls++ < 3) AUDIO_TRACE("stream %p: the app gave %d", (void *)a, got);
            pthread_mutex_lock(&a->lock);
            if (got <= 0) break; // nothing to play: the hardware runs on what it has, then stalls
            if (got > asked) got = asked;
            a->written += got;
            pthread_mutex_unlock(&a->lock);
            toTrack(a, burst, got);
            pthread_mutex_lock(&a->lock);
            if (got < asked) break;
        }
        // Wake after half a burst of play, or when something changes.
        struct timespec until;
        clock_gettime(CLOCK_REALTIME, &until);
        int64_t wait = (int64_t)a->burst * 500000000 / a->rate;
        if (wait < 1000000) wait = 1000000;
        until.tv_nsec += wait;
        until.tv_sec += until.tv_nsec / 1000000000; until.tv_nsec %= 1000000000;
        pthread_cond_timedwait(&a->wake, &a->lock, &until);
    }
    pthread_mutex_unlock(&a->lock);
    free(burst);
    return NULL;
}

MotuAudio *motu_audio_open(const char *api, int32_t rate, int32_t channels, int32_t encoding, int32_t sampleBytes,
                           int32_t burst, int32_t capacity, int32_t lowLatency, MotuAudioPull pull, void *context) {
    JNIEnv *env = motu_env();
    if (!env || rate <= 0 || channels <= 0 || sampleBytes <= 0) return NULL;
    static jmethodID m;
    if (!m) m = motu_static(env, "audioOpen", "(Ljava/lang/String;IIIZ)Ljava/lang/Object;");
    jstring name = (*env)->NewStringUTF(env, api);
    jobject track = m ? (*env)->CallStaticObjectMethod(env, motu_ndk(), m, name, rate, channels, encoding, (jboolean)lowLatency) : NULL;
    (*env)->DeleteLocalRef(env, name);
    if (motu_failed(env) || !track) { AUDIO_TRACE("%s: no AudioTrack for %d Hz x%d enc %d", api, rate, channels, encoding); return NULL; }
    MotuAudio *a = calloc(1, sizeof *a);
    a->track = (*env)->NewGlobalRef(env, track);
    (*env)->DeleteLocalRef(env, track);
    a->rate = rate; a->channels = channels; a->frameBytes = channels * sampleBytes; a->encoding = encoding;
    a->burst = burst > 0 ? burst : rate / 100; // 10 ms
    a->capacity = capacity >= a->burst * 2 ? capacity : a->burst * 2;
    a->pull = pull; a->context = context;
    pthread_mutex_init(&a->lock, NULL);
    pthread_cond_init(&a->wake, NULL);
    pthread_cond_init(&a->changed, NULL);
    a->tickNs = nowNs();
    pthread_create(&a->thread, NULL, pump, a);
    AUDIO_TRACE("%s: stream %p open, %d Hz x%d enc %d, burst %d", api, (void *)a, rate, channels, encoding, a->burst);
    return a;
}

void motu_audio_play(MotuAudio *a) {
    pthread_mutex_lock(&a->lock);
    tick(a);
    if (!a->playing) { a->playing = 1; a->dry = 0; trackCall(a, "audioPlay"); }
    pthread_cond_signal(&a->wake);
    pthread_mutex_unlock(&a->lock);
}

void motu_audio_pause(MotuAudio *a) {
    pthread_mutex_lock(&a->lock);
    tick(a);
    if (a->playing) { a->playing = 0; trackCall(a, "audioPause"); }
    pthread_cond_broadcast(&a->changed);
    pthread_mutex_unlock(&a->lock);
}

/** What was written and not played is dropped, as AudioTrack.flush drops it. */
void motu_audio_flush(MotuAudio *a) {
    pthread_mutex_lock(&a->lock);
    tick(a);
    a->written = (int64_t)a->played;
    trackCall(a, "audioFlush");
    pthread_cond_broadcast(&a->changed);
    pthread_mutex_unlock(&a->lock);
}

/** Stop: what was written plays out first for a pushed stream, as AudioTrack.stop lets it. */
void motu_audio_stop(MotuAudio *a, int drain) {
    pthread_mutex_lock(&a->lock);
    tick(a);
    while (drain && a->playing && (int64_t)a->played < a->written && !a->closing) {
        struct timespec until;
        clock_gettime(CLOCK_REALTIME, &until);
        until.tv_nsec += 2000000;
        until.tv_sec += until.tv_nsec / 1000000000; until.tv_nsec %= 1000000000;
        pthread_cond_timedwait(&a->changed, &a->lock, &until);
        tick(a);
    }
    a->playing = 0;
    a->written = (int64_t)a->played;
    trackCall(a, "audioStop");
    pthread_cond_broadcast(&a->changed);
    pthread_mutex_unlock(&a->lock);
}

int64_t motu_audio_push(MotuAudio *a, const void *data, int32_t frames, int64_t timeoutNs) {
    const uint8_t *p = data;
    int64_t done = 0, deadline = nowNs() + (timeoutNs > 0 ? timeoutNs : 0);
    pthread_mutex_lock(&a->lock);
    while (done < frames && !a->closing) {
        tick(a);
        int64_t n = room(a);
        if (n > frames - done) n = frames - done;
        if (n > 0) {
            a->written += n;
            pthread_mutex_unlock(&a->lock);
            toTrack(a, p + done * a->frameBytes, (int32_t)n);
            pthread_mutex_lock(&a->lock);
            done += n;
            continue;
        }
        // Full: a paused or stopped stream never drains, so a blocking write would wait out its timeout.
        if (timeoutNs <= 0 || nowNs() >= deadline) break;
        struct timespec until;
        clock_gettime(CLOCK_REALTIME, &until);
        until.tv_nsec += 1000000;
        until.tv_sec += until.tv_nsec / 1000000000; until.tv_nsec %= 1000000000;
        pthread_cond_timedwait(&a->changed, &a->lock, &until);
    }
    pthread_mutex_unlock(&a->lock);
    return done;
}

void motu_audio_volume(MotuAudio *a, float left, float right) {
    JNIEnv *env = motu_env();
    if (!env) return;
    static jmethodID m;
    if (!m) m = motu_static(env, "audioVolume", "(Ljava/lang/Object;FF)V");
    if (m) (*env)->CallStaticVoidMethod(env, motu_ndk(), m, a->track, left, right);
    motu_failed(env);
}

void motu_audio_position(MotuAudio *a, int64_t *played, int64_t *written, int64_t *atNs, int32_t *xruns) {
    pthread_mutex_lock(&a->lock);
    tick(a);
    if (played) *played = (int64_t)a->played;
    if (written) *written = a->written;
    if (atNs) *atNs = a->tickNs;
    if (xruns) *xruns = a->xruns;
    pthread_mutex_unlock(&a->lock);
}

void motu_audio_close(MotuAudio *a) {
    pthread_mutex_lock(&a->lock);
    a->closing = 1;
    pthread_cond_broadcast(&a->wake);
    pthread_cond_broadcast(&a->changed);
    pthread_mutex_unlock(&a->lock);
    if (!pthread_equal(pthread_self(), a->thread)) pthread_join(a->thread, NULL);
    else pthread_detach(a->thread);
    if (motu_audio_sink) motu_audio_sink(a, NULL, 0);
    trackCall(a, "audioRelease");
    JNIEnv *env = motu_env();
    if (env) (*env)->DeleteGlobalRef(env, a->track);
    pthread_mutex_destroy(&a->lock);
    pthread_cond_destroy(&a->wake);
    pthread_cond_destroy(&a->changed);
    free(a);
}

void motu_audio_refused(const char *api, const char *what) {
    char text[300];
    snprintf(text, sizeof text, "%s: %s", api, what);
    motu_log(5 /* WARN */, "motu-native", text);
    JNIEnv *env = motu_env();
    if (!env) return;
    static jmethodID m;
    if (!m) m = motu_static(env, "audioRefused", "(Ljava/lang/String;Ljava/lang/String;)V");
    jstring a = (*env)->NewStringUTF(env, api), t = (*env)->NewStringUTF(env, what);
    if (m) (*env)->CallStaticVoidMethod(env, motu_ndk(), m, a, t);
    (*env)->DeleteLocalRef(env, a); (*env)->DeleteLocalRef(env, t);
    motu_failed(env);
}
