// AChoreographer over the renderer's own android.view.Choreographer. A native frame callback IS a
// Choreographer.FrameCallback posted on the main thread (Ndk.choreographerPost): its frame time is the
// renderer's frame clock — the one the app's Java animations and Compose read — so native and Java code
// draw the same frame, and a renderer that holds its clock still holds native frames too.
//
// As on Android, a callback runs on the thread that took the choreographer, through that thread's ALooper:
// the Java frame lands in a list and signals an eventfd on the looper. The main thread has no ALooper here
// (its looper is Robolectric's Java one), so the main thread's callbacks run in the Java frame itself.
#include "ndk.h"

#include <pthread.h>
#include <stdlib.h>
#include <sys/eventfd.h>
#include <unistd.h>

typedef void (*FrameCallback)(long frameTimeNanos, void *data);
typedef void (*FrameCallback64)(int64_t frameTimeNanos, void *data);
typedef struct AChoreographerFrameCallbackData AChoreographerFrameCallbackData;
typedef void (*VsyncCallback)(const AChoreographerFrameCallbackData *callbackData, void *data);
typedef void (*RefreshRateCallback)(int64_t vsyncPeriodNanos, void *data);

enum Kind { FRAME, FRAME64, VSYNC, RATE };

typedef struct AChoreographer AChoreographer;
typedef struct Entry {
    AChoreographer *owner;
    enum Kind kind;
    void *fn, *data;
    int64_t frameTimeNanos, intervalNanos;
    struct Entry *next;
} Entry;

typedef struct Rate { RefreshRateCallback fn; void *data; struct Rate *next; } Rate;

struct AChoreographer {
    ALooper *looper;     // NULL: the main thread's, run in the Java frame
    int fd;
    pthread_mutex_t lock;
    Entry *ready, *last; // frames delivered, waiting for the owner's looper
    Rate *rates;
};

// One frame's data, as Android hands a vsync callback: a single timeline, the one the frame was drawn for.
struct AChoreographerFrameCallbackData { int64_t frameTimeNanos, vsyncId, expectedPresentNanos, deadlineNanos; };

static pthread_key_t current;
static pthread_once_t once = PTHREAD_ONCE_INIT;
static AChoreographer mainChoreographer = { .looper = NULL, .fd = -1, .lock = PTHREAD_MUTEX_INITIALIZER };
static void makeKey(void) { pthread_key_create(&current, NULL); }

static int registered(AChoreographer *c, RefreshRateCallback fn, void *data) {
    for (Rate *r = c->rates; r; r = r->next) if (r->fn == fn && r->data == data) return 1;
    return 0;
}

static void run(Entry *e) {
    AChoreographer *c = e->owner;
    switch (e->kind) {
    case FRAME: ((FrameCallback)e->fn)((long)e->frameTimeNanos, e->data); break;
    case FRAME64: ((FrameCallback64)e->fn)(e->frameTimeNanos, e->data); break;
    case VSYNC: {
        AChoreographerFrameCallbackData d = { e->frameTimeNanos, e->frameTimeNanos,
            e->frameTimeNanos + e->intervalNanos, e->frameTimeNanos + e->intervalNanos };
        ((VsyncCallback)e->fn)(&d, e->data);
        break;
    }
    case RATE: {
        // Unregistered since it was queued: Android does not call it either.
        pthread_mutex_lock(&c->lock);
        int still = registered(c, (RefreshRateCallback)e->fn, e->data);
        pthread_mutex_unlock(&c->lock);
        if (still) ((RefreshRateCallback)e->fn)(e->intervalNanos, e->data);
        break;
    }
    }
    free(e);
}

/** The owner's looper: every frame delivered since the last turn, in the order they came. */
static int drain(int fd, int events, void *data) {
    (void)events;
    AChoreographer *c = data;
    uint64_t v;
    (void)!read(fd, &v, sizeof v);
    pthread_mutex_lock(&c->lock);
    Entry *e = c->ready;
    c->ready = c->last = NULL;
    pthread_mutex_unlock(&c->lock);
    while (e) { Entry *next = e->next; run(e); e = next; }
    return 1;
}

static void deliver(Entry *e) {
    AChoreographer *c = e->owner;
    if (!c->looper) { run(e); return; } // the main thread: this is it
    e->next = NULL;
    pthread_mutex_lock(&c->lock);
    if (c->last) c->last->next = e; else c->ready = e;
    c->last = e;
    pthread_mutex_unlock(&c->lock);
    uint64_t one = 1;
    (void)!write(c->fd, &one, sizeof one);
}

static int onMainThread(JNIEnv *env) {
    static jmethodID m;
    if (!m) m = motu_static(env, "onMainThread", "()Z");
    jboolean main = m ? (*env)->CallStaticBooleanMethod(env, motu_ndk(), m) : JNI_FALSE;
    return !motu_failed(env) && main;
}

AChoreographer *AChoreographer_getInstance(void) {
    pthread_once(&once, makeKey);
    AChoreographer *c = pthread_getspecific(current);
    if (c) return c;
    JNIEnv *env = motu_env();
    if (!env) return NULL;
    if (onMainThread(env)) { pthread_setspecific(current, &mainChoreographer); return &mainChoreographer; }
    // Android's answer for a thread with no looper.
    ALooper *looper = ALooper_forThread();
    if (!looper) return NULL;
    c = calloc(1, sizeof *c);
    pthread_mutex_init(&c->lock, NULL);
    c->looper = looper;
    ALooper_acquire(looper);
    c->fd = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
    ALooper_addFd(looper, c->fd, 0, 1 /* INPUT */, drain, c);
    pthread_setspecific(current, c);
    return c;
}

static void post(AChoreographer *c, enum Kind kind, void *fn, void *data, int64_t delayMillis) {
    JNIEnv *env = motu_env();
    if (!c || !fn || !env) return;
    static jmethodID m;
    if (!m) m = motu_static(env, "choreographerPost", "(JJ)V");
    Entry *e = calloc(1, sizeof *e);
    *e = (Entry){ .owner = c, .kind = kind, .fn = fn, .data = data };
    if (m) (*env)->CallStaticVoidMethod(env, motu_ndk(), m, (jlong)(intptr_t)e, (jlong)delayMillis);
    if (!m || motu_failed(env)) free(e);
}

void AChoreographer_postFrameCallback(AChoreographer *c, FrameCallback fn, void *data) { post(c, FRAME, (void *)fn, data, 0); }
void AChoreographer_postFrameCallbackDelayed(AChoreographer *c, FrameCallback fn, void *data, long delayMillis) {
    post(c, FRAME, (void *)fn, data, delayMillis);
}
void AChoreographer_postFrameCallback64(AChoreographer *c, FrameCallback64 fn, void *data) { post(c, FRAME64, (void *)fn, data, 0); }
void AChoreographer_postFrameCallbackDelayed64(AChoreographer *c, FrameCallback64 fn, void *data, uint32_t delayMillis) {
    post(c, FRAME64, (void *)fn, data, delayMillis);
}
void AChoreographer_postVsyncCallback(AChoreographer *c, VsyncCallback fn, void *data) { post(c, VSYNC, (void *)fn, data, 0); }

/**
 * Called with the display's current period soon after registering, as Android does (it asks the display for
 * its latest configuration), on the owner's looper. Registering the same callback twice registers it once.
 */
void AChoreographer_registerRefreshRateCallback(AChoreographer *c, RefreshRateCallback fn, void *data) {
    JNIEnv *env = motu_env();
    if (!c || !fn || !env) return;
    pthread_mutex_lock(&c->lock);
    int known = registered(c, fn, data);
    if (!known) {
        Rate *r = malloc(sizeof *r);
        *r = (Rate){ fn, data, c->rates };
        c->rates = r;
    }
    pthread_mutex_unlock(&c->lock);
    if (known) return;
    static jmethodID m;
    if (!m) m = motu_static(env, "choreographerRate", "(J)V");
    Entry *e = calloc(1, sizeof *e);
    *e = (Entry){ .owner = c, .kind = RATE, .fn = (void *)fn, .data = data };
    if (m) (*env)->CallStaticVoidMethod(env, motu_ndk(), m, (jlong)(intptr_t)e);
    if (!m || motu_failed(env)) free(e);
}

void AChoreographer_unregisterRefreshRateCallback(AChoreographer *c, RefreshRateCallback fn, void *data) {
    if (!c) return;
    pthread_mutex_lock(&c->lock);
    for (Rate **r = &c->rates; *r; r = &(*r)->next)
        if ((*r)->fn == fn && (*r)->data == data) { Rate *gone = *r; *r = gone->next; free(gone); break; }
    pthread_mutex_unlock(&c->lock);
}

int64_t AChoreographerFrameCallbackData_getFrameTimeNanos(const AChoreographerFrameCallbackData *d) { return d->frameTimeNanos; }
size_t AChoreographerFrameCallbackData_getFrameTimelinesLength(const AChoreographerFrameCallbackData *d) { (void)d; return 1; }
size_t AChoreographerFrameCallbackData_getPreferredFrameTimelineIndex(const AChoreographerFrameCallbackData *d) { (void)d; return 0; }
int64_t AChoreographerFrameCallbackData_getFrameTimelineVsyncId(const AChoreographerFrameCallbackData *d, size_t i) {
    (void)i; return d->vsyncId;
}
int64_t AChoreographerFrameCallbackData_getFrameTimelineExpectedPresentationTimeNanos(const AChoreographerFrameCallbackData *d, size_t i) {
    (void)i; return d->expectedPresentNanos;
}
int64_t AChoreographerFrameCallbackData_getFrameTimelineDeadlineNanos(const AChoreographerFrameCallbackData *d, size_t i) {
    (void)i; return d->deadlineNanos;
}

// Ndk's FrameCallback (or its refresh-rate answer) → here, on the main thread.
static void JNICALL choreographerFrame(JNIEnv *env, jclass cls, jlong entry, jlong frameTimeNanos, jlong intervalNanos) {
    (void)env; (void)cls;
    Entry *e = (Entry *)(intptr_t)entry;
    e->frameTimeNanos = frameTimeNanos;
    e->intervalNanos = intervalNanos;
    deliver(e);
}

void motu_choreographer_attach(JNIEnv *env, jclass ndk) {
    JNINativeMethod m = { "choreographerFrame", "(JJJ)V", (void *)choreographerFrame };
    if ((*env)->RegisterNatives(env, ndk, &m, 1) != 0) motu_failed(env);
}

NDK_EXPORT(AChoreographer_getInstance)
NDK_EXPORT(AChoreographer_postFrameCallback) NDK_EXPORT(AChoreographer_postFrameCallbackDelayed)
NDK_EXPORT(AChoreographer_postFrameCallback64) NDK_EXPORT(AChoreographer_postFrameCallbackDelayed64)
NDK_EXPORT(AChoreographer_postVsyncCallback)
NDK_EXPORT(AChoreographer_registerRefreshRateCallback) NDK_EXPORT(AChoreographer_unregisterRefreshRateCallback)
NDK_EXPORT(AChoreographerFrameCallbackData_getFrameTimeNanos)
NDK_EXPORT(AChoreographerFrameCallbackData_getFrameTimelinesLength)
NDK_EXPORT(AChoreographerFrameCallbackData_getPreferredFrameTimelineIndex)
NDK_EXPORT(AChoreographerFrameCallbackData_getFrameTimelineVsyncId)
NDK_EXPORT(AChoreographerFrameCallbackData_getFrameTimelineExpectedPresentationTimeNanos)
NDK_EXPORT(AChoreographerFrameCallbackData_getFrameTimelineDeadlineNanos)
