// ASensorManager / ASensor / ASensorEventQueue over the app's own SensorManager. A native event queue IS a
// SensorEventListener registered there (Ndk.SensorQueue): whatever reaches the app's Java listeners — motu's
// sensor knobs — reaches the native queue, and motu's sensor witness sees the native app listening. Events
// land in a ring and signal an eventfd on the queue's looper, as Android's sensor channel does.
#include "ndk.h"

#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <unistd.h>

typedef struct ASensorEvent {
    int32_t version, sensor, type, reserved0;
    int64_t timestamp;
    union { float data[16]; uint64_t u64[8]; };
    uint32_t flags;
    int32_t reserved1[3];
} ASensorEvent; // 104 bytes, the NDK's layout

typedef struct ASensor {
    int type;
    char name[128], vendor[128], stringType[128];
    float resolution, maxRange;
    int minDelay, reportingMode, fifoMax, fifoReserved, wakeUp;
} ASensor;
typedef struct ASensorManager { int unused; } ASensorManager;
typedef ASensor const *ASensorRef;
typedef ASensorRef const *ASensorList;

#define RING 512
typedef struct ASensorEventQueue {
    pthread_mutex_t lock;
    int fd;
    ALooper *looper;
    jobject listener;              // Ndk.SensorQueue (global ref)
    ASensorEvent ring[RING]; int head, count;
} ASensorEventQueue;

static ASensorManager manager;
static ASensor *sensors[64];       // by type, made when first asked for
static ASensorRef list[64];
static pthread_mutex_t sensorsLock = PTHREAD_MUTEX_INITIALIZER;

ASensorManager *ASensorManager_getInstance(void) { return &manager; }
ASensorManager *ASensorManager_getInstanceForPackage(const char *packageName) { (void)packageName; return &manager; }

/** The app's default sensor of this type, or NULL when its SensorManager has none. */
static ASensor *sensorOf(int type) {
    if (type <= 0 || type >= 64) return NULL;
    pthread_mutex_lock(&sensorsLock);
    ASensor *s = sensors[type];
    if (!s) {
        JNIEnv *env = motu_env();
        static jmethodID info;
        if (env && !info) info = motu_static(env, "sensorInfo", "(I)[Ljava/lang/String;");
        jobjectArray a = env && info ? (*env)->CallStaticObjectMethod(env, motu_ndk(), info, type) : NULL;
        if (env && !motu_failed(env) && a) {
            char v[10][128] = {{0}};
            for (int i = 0; i < 10 && i < (*env)->GetArrayLength(env, a); i++) {
                jstring str = (*env)->GetObjectArrayElement(env, a, i);
                const char *c = (*env)->GetStringUTFChars(env, str, NULL);
                snprintf(v[i], sizeof v[i], "%s", c);
                (*env)->ReleaseStringUTFChars(env, str, c);
                (*env)->DeleteLocalRef(env, str);
            }
            (*env)->DeleteLocalRef(env, a);
            s = calloc(1, sizeof *s);
            s->type = type;
            snprintf(s->name, sizeof s->name, "%s", v[0]);
            snprintf(s->vendor, sizeof s->vendor, "%s", v[1]);
            snprintf(s->stringType, sizeof s->stringType, "%s", v[2]);
            s->resolution = strtof(v[3], NULL); s->minDelay = atoi(v[4]); s->maxRange = strtof(v[5], NULL);
            s->reportingMode = atoi(v[6]); s->fifoMax = atoi(v[7]); s->fifoReserved = atoi(v[8]); s->wakeUp = atoi(v[9]);
            sensors[type] = s;
        }
    }
    pthread_mutex_unlock(&sensorsLock);
    return s;
}

ASensor const *ASensorManager_getDefaultSensor(ASensorManager *m, int type) { (void)m; return sensorOf(type); }
ASensor const *ASensorManager_getDefaultSensorEx(ASensorManager *m, int type, _Bool wakeUp) {
    ASensor *s = sensorOf(type); (void)m;
    return s && s->wakeUp == wakeUp ? s : NULL;
}

int ASensorManager_getSensorList(ASensorManager *m, ASensorList *out) {
    (void)m;
    JNIEnv *env = motu_env();
    int n = 0;
    if (env) {
        jmethodID types = motu_static(env, "sensorTypes", "()[I");
        jintArray a = types ? (*env)->CallStaticObjectMethod(env, motu_ndk(), types) : NULL;
        if (!motu_failed(env) && a) {
            jint t[64];
            jsize count = (*env)->GetArrayLength(env, a);
            if (count > 64) count = 64;
            (*env)->GetIntArrayRegion(env, a, 0, count, t);
            (*env)->DeleteLocalRef(env, a);
            for (int i = 0; i < count; i++) { ASensor *s = sensorOf(t[i]); if (s) list[n++] = s; }
        }
    }
    if (out) *out = list;
    return n;
}

const char *ASensor_getName(ASensor const *s) { return s->name; }
const char *ASensor_getVendor(ASensor const *s) { return s->vendor; }
const char *ASensor_getStringType(ASensor const *s) { return s->stringType; }
int ASensor_getType(ASensor const *s) { return s->type; }
int ASensor_getHandle(ASensor const *s) { return s->type; } // one sensor per type: its type is its handle
float ASensor_getResolution(ASensor const *s) { return s->resolution; }
int ASensor_getMinDelay(ASensor const *s) { return s->minDelay; }
int ASensor_getFifoMaxEventCount(ASensor const *s) { return s->fifoMax; }
int ASensor_getFifoReservedEventCount(ASensor const *s) { return s->fifoReserved; }
int ASensor_getReportingMode(ASensor const *s) { return s->reportingMode; }
_Bool ASensor_isWakeUpSensor(ASensor const *s) { return s->wakeUp; }

ASensorEventQueue *ASensorManager_createEventQueue(ASensorManager *m, ALooper *looper, int ident, ALooper_callbackFunc callback, void *data) {
    (void)m;
    JNIEnv *env = motu_env();
    if (!env || !looper) return NULL;
    static jmethodID make;
    if (!make) make = motu_static(env, "sensorQueue", "(J)Ljava/lang/Object;");
    ASensorEventQueue *q = calloc(1, sizeof *q);
    jobject listener = (*env)->CallStaticObjectMethod(env, motu_ndk(), make, (jlong)(intptr_t)q);
    if (motu_failed(env) || !listener) { free(q); return NULL; }
    q->listener = (*env)->NewGlobalRef(env, listener);
    (*env)->DeleteLocalRef(env, listener);
    pthread_mutex_init(&q->lock, NULL);
    q->fd = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
    q->looper = looper;
    ALooper_acquire(looper);
    ALooper_addFd(looper, q->fd, ident, 1 /* INPUT */, callback, data);
    return q;
}

static int listenerCall(ASensorEventQueue *q, const char *method, int type, int periodUs) {
    JNIEnv *env = motu_env();
    if (!env) return -1;
    jmethodID m = motu_static(env, method, "(Ljava/lang/Object;II)Z");
    jboolean ok = m ? (*env)->CallStaticBooleanMethod(env, motu_ndk(), m, q->listener, type, periodUs) : JNI_FALSE;
    return !motu_failed(env) && ok ? 0 : -1;
}

int ASensorManager_destroyEventQueue(ASensorManager *m, ASensorEventQueue *q) {
    (void)m;
    listenerCall(q, "sensorClose", 0, 0);
    ALooper_removeFd(q->looper, q->fd);
    ALooper_release(q->looper);
    JNIEnv *env = motu_env();
    if (env) (*env)->DeleteGlobalRef(env, q->listener);
    close(q->fd);
    pthread_mutex_destroy(&q->lock);
    free(q);
    return 0;
}

#define SENSOR_DELAY_NORMAL_US 200000
int ASensorEventQueue_registerSensor(ASensorEventQueue *q, ASensor const *s, int32_t periodUs, int64_t maxLatencyUs) {
    (void)maxLatencyUs;
    return s ? listenerCall(q, "sensorEnable", s->type, periodUs) : -22;
}
int ASensorEventQueue_enableSensor(ASensorEventQueue *q, ASensor const *s) {
    return s ? listenerCall(q, "sensorEnable", s->type, SENSOR_DELAY_NORMAL_US) : -22;
}
int ASensorEventQueue_disableSensor(ASensorEventQueue *q, ASensor const *s) {
    return s ? listenerCall(q, "sensorDisable", s->type, 0) : -22;
}
int ASensorEventQueue_setEventRate(ASensorEventQueue *q, ASensor const *s, int32_t usec) {
    return s ? listenerCall(q, "sensorRate", s->type, usec) : -22;
}

int ASensorEventQueue_hasEvents(ASensorEventQueue *q) {
    pthread_mutex_lock(&q->lock);
    int has = q->count > 0;
    pthread_mutex_unlock(&q->lock);
    return has;
}

ssize_t ASensorEventQueue_getEvents(ASensorEventQueue *q, ASensorEvent *events, size_t count) {
    pthread_mutex_lock(&q->lock);
    size_t n = 0;
    while (n < count && q->count > 0) {
        events[n++] = q->ring[q->head];
        q->head = (q->head + 1) % RING;
        q->count--;
    }
    if (q->count == 0) { uint64_t v; (void)!read(q->fd, &v, sizeof v); }
    pthread_mutex_unlock(&q->lock);
    return (ssize_t)n;
}

// Ndk.SensorQueue.onSensorChanged → here, on the main thread.
static void JNICALL sensorEvent(JNIEnv *env, jclass c, jlong queue, jint type, jint accuracy, jlong timestamp, jfloatArray values) {
    (void)c;
    ASensorEventQueue *q = (ASensorEventQueue *)(intptr_t)queue;
    ASensorEvent e = { .version = sizeof(ASensorEvent), .sensor = type, .type = type, .timestamp = timestamp };
    jsize n = (*env)->GetArrayLength(env, values);
    if (n > 16) n = 16;
    (*env)->GetFloatArrayRegion(env, values, 0, n, e.data);
    // The vector sensors carry their accuracy as the status byte after x, y, z (ASensorVector).
    if (type == 1 || type == 2 || type == 3 || type == 4) ((int8_t *)e.data)[12] = (int8_t)accuracy;
    pthread_mutex_lock(&q->lock);
    if (q->count == RING) { q->head = (q->head + 1) % RING; q->count--; } // full: the oldest goes, as on a device
    q->ring[(q->head + q->count++) % RING] = e;
    pthread_mutex_unlock(&q->lock);
    uint64_t one = 1;
    (void)!write(q->fd, &one, sizeof one);
}

void motu_sensor_attach(JNIEnv *env, jclass ndk) {
    JNINativeMethod m = { "sensorEvent", "(JIIJ[F)V", (void *)sensorEvent };
    if ((*env)->RegisterNatives(env, ndk, &m, 1) != 0) motu_failed(env);
}

NDK_EXPORT(ASensorManager_getInstance) NDK_EXPORT(ASensorManager_getInstanceForPackage)
NDK_EXPORT(ASensorManager_getDefaultSensor) NDK_EXPORT(ASensorManager_getDefaultSensorEx)
NDK_EXPORT(ASensorManager_getSensorList) NDK_EXPORT(ASensorManager_createEventQueue)
NDK_EXPORT(ASensorManager_destroyEventQueue)
NDK_EXPORT(ASensor_getName) NDK_EXPORT(ASensor_getVendor) NDK_EXPORT(ASensor_getStringType) NDK_EXPORT(ASensor_getType)
NDK_EXPORT(ASensor_getHandle) NDK_EXPORT(ASensor_getResolution) NDK_EXPORT(ASensor_getMinDelay)
NDK_EXPORT(ASensor_getFifoMaxEventCount) NDK_EXPORT(ASensor_getFifoReservedEventCount)
NDK_EXPORT(ASensor_getReportingMode) NDK_EXPORT(ASensor_isWakeUpSensor)
NDK_EXPORT(ASensorEventQueue_registerSensor) NDK_EXPORT(ASensorEventQueue_enableSensor)
NDK_EXPORT(ASensorEventQueue_disableSensor) NDK_EXPORT(ASensorEventQueue_setEventRate)
NDK_EXPORT(ASensorEventQueue_hasEvents) NDK_EXPORT(ASensorEventQueue_getEvents)
