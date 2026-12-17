// AInputEvent (key and motion), AInputQueue, and their way in from Java: AMotionEvent_fromJava /
// AKeyEvent_fromJava copy the renderer's own MotionEvent / KeyEvent — the ones motu's finger and keyboard
// already deliver — field for field. Times are nanoseconds, as the NDK reports them.
#include "ndk.h"

#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <unistd.h>

enum { EVENT_KEY = 1, EVENT_MOTION = 2 };
#define AXES 48     // AMOTION_EVENT_AXIS_X (0) .. AMOTION_EVENT_AXIS_GENERIC_16 (47)
#define POINTERS 16
enum { AXIS_X = 0, AXIS_Y = 1, AXIS_PRESSURE = 2, AXIS_SIZE = 3, AXIS_TOUCH_MAJOR = 4, AXIS_TOUCH_MINOR = 5,
       AXIS_TOOL_MAJOR = 6, AXIS_TOOL_MINOR = 7, AXIS_ORIENTATION = 8 };

typedef struct AInputEvent {
    int32_t type, deviceId, source, displayId, action, flags, metaState, buttonState, edgeFlags, actionButton,
        keyCode, scanCode, repeatCount, classification;
    int64_t downTime, eventTime;
    float xOffset, yOffset, xPrecision, yPrecision;
    int32_t pointerCount;
    struct { int32_t id, toolType; float axes[AXES]; } pointers[POINTERS];
} AInputEvent;

// The ints Ndk.keyEvent / Ndk.motionEvent return, in this order.
enum { F_TYPE, F_DEVICE, F_SOURCE, F_DISPLAY, F_ACTION, F_FLAGS, F_META, F_BUTTONS, F_EDGES, F_ACTION_BUTTON,
       F_KEYCODE, F_SCANCODE, F_REPEAT, F_CLASSIFICATION, F_POINTERS, F_INTS };

static AInputEvent *fromJava(JNIEnv *env, jobject event, const char *method, const char *sig) {
    if (!event) return NULL;
    jmethodID ints = motu_static(env, method, sig);
    jmethodID longs = motu_static(env, "eventTimes", "(Landroid/view/InputEvent;)[J");
    jmethodID floats = motu_static(env, "motionAxes", "(Landroid/view/InputEvent;)[F");
    if (!ints || !longs || !floats) return NULL;
    jintArray i = (*env)->CallStaticObjectMethod(env, motu_ndk(), ints, event);
    jlongArray l = (*env)->CallStaticObjectMethod(env, motu_ndk(), longs, event);
    jfloatArray f = (*env)->CallStaticObjectMethod(env, motu_ndk(), floats, event);
    if (motu_failed(env) || !i || !l || !f) return NULL;
    AInputEvent *e = calloc(1, sizeof *e);
    jint v[F_INTS];
    (*env)->GetIntArrayRegion(env, i, 0, F_INTS, v);
    e->type = v[F_TYPE]; e->deviceId = v[F_DEVICE]; e->source = v[F_SOURCE]; e->displayId = v[F_DISPLAY];
    e->action = v[F_ACTION]; e->flags = v[F_FLAGS]; e->metaState = v[F_META]; e->buttonState = v[F_BUTTONS];
    e->edgeFlags = v[F_EDGES]; e->actionButton = v[F_ACTION_BUTTON]; e->keyCode = v[F_KEYCODE];
    e->scanCode = v[F_SCANCODE]; e->repeatCount = v[F_REPEAT]; e->classification = v[F_CLASSIFICATION];
    e->pointerCount = v[F_POINTERS] > POINTERS ? POINTERS : v[F_POINTERS];
    jlong t[2];
    (*env)->GetLongArrayRegion(env, l, 0, 2, t);
    e->downTime = t[0]; e->eventTime = t[1];
    // Floats: xOffset, yOffset, xPrecision, yPrecision, then per pointer: id, toolType, AXES values.
    jsize n = (*env)->GetArrayLength(env, f);
    float *a = malloc(sizeof(float) * (n ? n : 1));
    (*env)->GetFloatArrayRegion(env, f, 0, n, a);
    if (n >= 4) { e->xOffset = a[0]; e->yOffset = a[1]; e->xPrecision = a[2]; e->yPrecision = a[3]; }
    for (int p = 0; p < e->pointerCount && 4 + (p + 1) * (2 + AXES) <= n; p++) {
        float *at = a + 4 + p * (2 + AXES);
        e->pointers[p].id = (int32_t)at[0]; e->pointers[p].toolType = (int32_t)at[1];
        memcpy(e->pointers[p].axes, at + 2, sizeof(float) * AXES);
    }
    free(a);
    (*env)->DeleteLocalRef(env, i); (*env)->DeleteLocalRef(env, l); (*env)->DeleteLocalRef(env, f);
    return e;
}

const AInputEvent *AMotionEvent_fromJava(JNIEnv *env, jobject motionEvent) {
    return fromJava(env, motionEvent, "motionEvent", "(Landroid/view/MotionEvent;)[I");
}
const AInputEvent *AKeyEvent_fromJava(JNIEnv *env, jobject keyEvent) {
    return fromJava(env, keyEvent, "keyEvent", "(Landroid/view/KeyEvent;)[I");
}
void AInputEvent_release(const AInputEvent *e) { free((void *)e); }

int32_t AInputEvent_getType(const AInputEvent *e) { return e->type; }
int32_t AInputEvent_getDeviceId(const AInputEvent *e) { return e->deviceId; }
int32_t AInputEvent_getSource(const AInputEvent *e) { return e->source; }
int32_t AInputEvent_getDisplayId(const AInputEvent *e) { return e->displayId; }

int32_t AKeyEvent_getAction(const AInputEvent *e) { return e->action; }
int32_t AKeyEvent_getFlags(const AInputEvent *e) { return e->flags; }
int32_t AKeyEvent_getKeyCode(const AInputEvent *e) { return e->keyCode; }
int32_t AKeyEvent_getScanCode(const AInputEvent *e) { return e->scanCode; }
int32_t AKeyEvent_getMetaState(const AInputEvent *e) { return e->metaState; }
int32_t AKeyEvent_getRepeatCount(const AInputEvent *e) { return e->repeatCount; }
int64_t AKeyEvent_getDownTime(const AInputEvent *e) { return e->downTime; }
int64_t AKeyEvent_getEventTime(const AInputEvent *e) { return e->eventTime; }

int32_t AMotionEvent_getAction(const AInputEvent *e) { return e->action; }
int32_t AMotionEvent_getFlags(const AInputEvent *e) { return e->flags; }
int32_t AMotionEvent_getMetaState(const AInputEvent *e) { return e->metaState; }
int32_t AMotionEvent_getButtonState(const AInputEvent *e) { return e->buttonState; }
int32_t AMotionEvent_getEdgeFlags(const AInputEvent *e) { return e->edgeFlags; }
int32_t AMotionEvent_getActionButton(const AInputEvent *e) { return e->actionButton; }
int32_t AMotionEvent_getClassification(const AInputEvent *e) { return e->classification; }
int64_t AMotionEvent_getDownTime(const AInputEvent *e) { return e->downTime; }
int64_t AMotionEvent_getEventTime(const AInputEvent *e) { return e->eventTime; }
float AMotionEvent_getXOffset(const AInputEvent *e) { return e->xOffset; }
float AMotionEvent_getYOffset(const AInputEvent *e) { return e->yOffset; }
float AMotionEvent_getXPrecision(const AInputEvent *e) { return e->xPrecision; }
float AMotionEvent_getYPrecision(const AInputEvent *e) { return e->yPrecision; }
size_t AMotionEvent_getPointerCount(const AInputEvent *e) { return (size_t)e->pointerCount; }
size_t AMotionEvent_getHistorySize(const AInputEvent *e) { (void)e; return 0; } // one sample per event, no batching

static float axis(const AInputEvent *e, int32_t a, size_t i) {
    return (i < (size_t)e->pointerCount && a >= 0 && a < AXES) ? e->pointers[i].axes[a] : 0;
}
int32_t AMotionEvent_getPointerId(const AInputEvent *e, size_t i) { return i < (size_t)e->pointerCount ? e->pointers[i].id : -1; }
int32_t AMotionEvent_getToolType(const AInputEvent *e, size_t i) { return i < (size_t)e->pointerCount ? e->pointers[i].toolType : 0; }
float AMotionEvent_getAxisValue(const AInputEvent *e, int32_t a, size_t i) { return axis(e, a, i); }
float AMotionEvent_getX(const AInputEvent *e, size_t i) { return axis(e, AXIS_X, i); }
float AMotionEvent_getY(const AInputEvent *e, size_t i) { return axis(e, AXIS_Y, i); }
float AMotionEvent_getRawX(const AInputEvent *e, size_t i) { return axis(e, AXIS_X, i) + e->xOffset; }
float AMotionEvent_getRawY(const AInputEvent *e, size_t i) { return axis(e, AXIS_Y, i) + e->yOffset; }
float AMotionEvent_getPressure(const AInputEvent *e, size_t i) { return axis(e, AXIS_PRESSURE, i); }
float AMotionEvent_getSize(const AInputEvent *e, size_t i) { return axis(e, AXIS_SIZE, i); }
float AMotionEvent_getTouchMajor(const AInputEvent *e, size_t i) { return axis(e, AXIS_TOUCH_MAJOR, i); }
float AMotionEvent_getTouchMinor(const AInputEvent *e, size_t i) { return axis(e, AXIS_TOUCH_MINOR, i); }
float AMotionEvent_getToolMajor(const AInputEvent *e, size_t i) { return axis(e, AXIS_TOOL_MAJOR, i); }
float AMotionEvent_getToolMinor(const AInputEvent *e, size_t i) { return axis(e, AXIS_TOOL_MINOR, i); }
float AMotionEvent_getOrientation(const AInputEvent *e, size_t i) { return axis(e, AXIS_ORIENTATION, i); }

// ---- AInputQueue: events in order, signalled on an eventfd the queue's looper watches, as Android's input
// channel is. Its producer on a device is NativeActivity's window; the renderer has no NativeActivity yet,
// so motu_input_queue_* is how one hands events in.

typedef struct AInputQueue {
    pthread_mutex_t lock;
    int fd;
    AInputEvent **events; int count, capacity;
    ALooper *looper;
} AInputQueue;

__attribute__((visibility("default"))) AInputQueue *motu_input_queue_new(void) {
    AInputQueue *q = calloc(1, sizeof *q);
    pthread_mutex_init(&q->lock, NULL);
    q->fd = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
    return q;
}

/** Takes ownership of the event (an AMotionEvent_fromJava / AKeyEvent_fromJava copy). */
__attribute__((visibility("default"))) void motu_input_queue_push(AInputQueue *q, AInputEvent *e) {
    pthread_mutex_lock(&q->lock);
    if (q->count == q->capacity) { q->capacity = q->capacity ? q->capacity * 2 : 16; q->events = realloc(q->events, sizeof(void *) * q->capacity); }
    q->events[q->count++] = e;
    pthread_mutex_unlock(&q->lock);
    uint64_t one = 1;
    (void)!write(q->fd, &one, sizeof one);
}

void AInputQueue_attachLooper(AInputQueue *q, ALooper *looper, int ident, ALooper_callbackFunc callback, void *data) {
    q->looper = looper;
    ALooper_addFd(looper, q->fd, ident, 1 /* INPUT */, callback, data);
}
void AInputQueue_detachLooper(AInputQueue *q) {
    if (q->looper) ALooper_removeFd(q->looper, q->fd);
    q->looper = NULL;
}
int32_t AInputQueue_hasEvents(AInputQueue *q) {
    pthread_mutex_lock(&q->lock);
    int has = q->count > 0;
    pthread_mutex_unlock(&q->lock);
    return has;
}
int32_t AInputQueue_getEvent(AInputQueue *q, AInputEvent **out) {
    pthread_mutex_lock(&q->lock);
    int32_t r = -1;
    if (q->count > 0) {
        *out = q->events[0];
        memmove(q->events, q->events + 1, sizeof(void *) * --q->count);
        r = 0;
    }
    if (q->count == 0) { uint64_t v; (void)!read(q->fd, &v, sizeof v); }
    pthread_mutex_unlock(&q->lock);
    return r;
}
// No IME in front of the app's native window: nothing is pre-dispatched, the app handles every event.
int32_t AInputQueue_preDispatchEvent(AInputQueue *q, AInputEvent *e) { (void)q; (void)e; return 0; }
void AInputQueue_finishEvent(AInputQueue *q, AInputEvent *e, int handled) { (void)q; (void)handled; free(e); }

NDK_EXPORT(AMotionEvent_fromJava) NDK_EXPORT(AKeyEvent_fromJava) NDK_EXPORT(AInputEvent_release)
NDK_EXPORT(AInputEvent_getType) NDK_EXPORT(AInputEvent_getDeviceId) NDK_EXPORT(AInputEvent_getSource)
NDK_EXPORT(AInputEvent_getDisplayId)
NDK_EXPORT(AKeyEvent_getAction) NDK_EXPORT(AKeyEvent_getFlags) NDK_EXPORT(AKeyEvent_getKeyCode)
NDK_EXPORT(AKeyEvent_getScanCode) NDK_EXPORT(AKeyEvent_getMetaState) NDK_EXPORT(AKeyEvent_getRepeatCount)
NDK_EXPORT(AKeyEvent_getDownTime) NDK_EXPORT(AKeyEvent_getEventTime)
NDK_EXPORT(AMotionEvent_getAction) NDK_EXPORT(AMotionEvent_getFlags) NDK_EXPORT(AMotionEvent_getMetaState)
NDK_EXPORT(AMotionEvent_getButtonState) NDK_EXPORT(AMotionEvent_getEdgeFlags) NDK_EXPORT(AMotionEvent_getActionButton)
NDK_EXPORT(AMotionEvent_getClassification)
NDK_EXPORT(AMotionEvent_getDownTime) NDK_EXPORT(AMotionEvent_getEventTime) NDK_EXPORT(AMotionEvent_getXOffset)
NDK_EXPORT(AMotionEvent_getYOffset) NDK_EXPORT(AMotionEvent_getXPrecision) NDK_EXPORT(AMotionEvent_getYPrecision)
NDK_EXPORT(AMotionEvent_getPointerCount) NDK_EXPORT(AMotionEvent_getHistorySize) NDK_EXPORT(AMotionEvent_getPointerId)
NDK_EXPORT(AMotionEvent_getToolType) NDK_EXPORT(AMotionEvent_getAxisValue) NDK_EXPORT(AMotionEvent_getX)
NDK_EXPORT(AMotionEvent_getY) NDK_EXPORT(AMotionEvent_getRawX) NDK_EXPORT(AMotionEvent_getRawY)
NDK_EXPORT(AMotionEvent_getPressure) NDK_EXPORT(AMotionEvent_getSize) NDK_EXPORT(AMotionEvent_getTouchMajor)
NDK_EXPORT(AMotionEvent_getTouchMinor) NDK_EXPORT(AMotionEvent_getToolMajor) NDK_EXPORT(AMotionEvent_getToolMinor)
NDK_EXPORT(AMotionEvent_getOrientation)
NDK_EXPORT(AInputQueue_attachLooper) NDK_EXPORT(AInputQueue_detachLooper) NDK_EXPORT(AInputQueue_hasEvents)
NDK_EXPORT(AInputQueue_getEvent) NDK_EXPORT(AInputQueue_preDispatchEvent) NDK_EXPORT(AInputQueue_finishEvent)
