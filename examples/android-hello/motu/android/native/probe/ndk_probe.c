// An Android library, built with the real NDK, that calls motu's NDK layer the way an app's native code does:
// System.loadLibrary("motu_ndk_probe") → bionic_translation's linker → libandroid/liblog → motu. Each probe
// reports what the NDK answered; NdkProbeTest holds it against what the renderer's Android says.
#include <aaudio/AAudio.h>
#include <android/asset_manager_jni.h>
#include <android/bitmap.h>
#include <android/choreographer.h>
#include <android/configuration.h>
#include <android/input.h>
#include <android/log.h>
#include <android/looper.h>
#include <android/native_activity.h>
#include <android/native_window_jni.h>
#include <android/sensor.h>
#include <EGL/egl.h>
#include <SLES/OpenSLES.h>
#include <SLES/OpenSLES_Android.h>
#include <GLES3/gl3.h>
#include <jni.h>
#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <time.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static jstring out(JNIEnv *env, const char *s) { return (*env)->NewStringUTF(env, s); }

JNIEXPORT jint JNI_OnLoad(JavaVM *vm, void *reserved) {
    __android_log_print(ANDROID_LOG_INFO, "motu-probe", "JNI_OnLoad %d", 42);
    return JNI_VERSION_1_6;
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_log(JNIEnv *env, jclass c, jstring text) {
    const char *t = (*env)->GetStringUTFChars(env, text, 0);
    __android_log_print(ANDROID_LOG_WARN, "motu-probe", "%s", t);
    (*env)->ReleaseStringUTFChars(env, text, t);
    return out(env, "logged");
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_asset(JNIEnv *env, jclass c, jobject assets, jstring name) {
    AAssetManager *am = AAssetManager_fromJava(env, assets);
    const char *n = (*env)->GetStringUTFChars(env, name, 0);
    AAsset *a = AAssetManager_open(am, n, AASSET_MODE_STREAMING);
    char r[256];
    if (!a) snprintf(r, sizeof r, "missing");
    else {
        unsigned char head[4] = {0};
        int got = AAsset_read(a, head, 4);
        long length = (long)AAsset_getLength(a), remaining = (long)AAsset_getRemainingLength(a);
        AAsset_seek(a, -2, SEEK_END);
        long afterSeek = (long)AAsset_getRemainingLength(a);
        off_t start, len;
        int fd = AAsset_openFileDescriptor(a, &start, &len);
        unsigned char viaFd[4] = {0};
        if (fd >= 0) { pread(fd, viaFd, 4, start); close(fd); }
        snprintf(r, sizeof r, "length=%ld read=%d head=%02x%02x%02x%02x remaining=%ld afterSeek=%ld fd=%s fdHead=%02x%02x%02x%02x",
                 length, got, head[0], head[1], head[2], head[3], remaining, afterSeek, fd >= 0 ? "yes" : "no",
                 viaFd[0], viaFd[1], viaFd[2], viaFd[3]);
        AAsset_close(a);
    }
    (*env)->ReleaseStringUTFChars(env, name, n);
    AAssetManager *again = AAssetManager_fromJava(env, assets);
    char r2[300];
    snprintf(r2, sizeof r2, "%s sameManager=%s", r, again == am ? "yes" : "no");
    return out(env, r2);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_configuration(JNIEnv *env, jclass c, jobject assets) {
    AConfiguration *config = AConfiguration_new();
    AConfiguration_fromAssetManager(config, AAssetManager_fromJava(env, assets));
    char lang[3] = {0}, country[3] = {0};
    AConfiguration_getLanguage(config, lang);
    AConfiguration_getCountry(config, country);
    char r[256];
    snprintf(r, sizeof r, "density=%d sdk=%d orientation=%d widthDp=%d heightDp=%d language=%s country=%s",
             AConfiguration_getDensity(config), AConfiguration_getSdkVersion(config), AConfiguration_getOrientation(config),
             AConfiguration_getScreenWidthDp(config), AConfiguration_getScreenHeightDp(config), lang, country);
    AConfiguration_delete(config);
    return out(env, r);
}

static int callbacks;
static int countAndStop(int fd, int events, void *data) { char b; read(fd, &b, 1); callbacks++; return 0; }

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_looper(JNIEnv *env, jclass c) {
    char r[256];
    int before = ALooper_forThread() != NULL;
    ALooper *looper = ALooper_prepare(ALOOPER_PREPARE_ALLOW_NON_CALLBACKS);
    int same = ALooper_forThread() == looper;
    int p[2], q[2];
    pipe(p); pipe(q);
    int added = ALooper_addFd(looper, p[0], 7, ALOOPER_EVENT_INPUT, NULL, NULL);
    write(p[1], "x", 1);
    int fd = -1, events = 0;
    int ident = ALooper_pollOnce(0, &fd, &events, NULL);
    char b; read(p[0], &b, 1);
    int idle = ALooper_pollOnce(0, NULL, NULL, NULL);
    ALooper_wake(looper);
    int woken = ALooper_pollOnce(1000, NULL, NULL, NULL);
    ALooper_addFd(looper, q[0], 0, ALOOPER_EVENT_INPUT, countAndStop, NULL);
    write(q[1], "y", 1);
    int called = ALooper_pollOnce(0, NULL, NULL, NULL);
    int removedAlready = ALooper_removeFd(looper, q[0]);
    ALooper_removeFd(looper, p[0]);
    close(p[0]); close(p[1]); close(q[0]); close(q[1]);
    snprintf(r, sizeof r, "before=%d same=%d added=%d ident=%d fdMatches=%d input=%d idle=%d woken=%d called=%d callbacks=%d removedAlready=%d",
             before, same, added, ident, fd == p[0], (events & ALOOPER_EVENT_INPUT) != 0, idle, woken, called, callbacks, removedAlready);
    return out(env, r);
}

static ASensorEventQueue *sensorQueue;

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_sensorStart(JNIEnv *env, jclass c) {
    ASensorManager *sm = ASensorManager_getInstanceForPackage("dev.motu.probe");
    ASensorList list;
    int count = ASensorManager_getSensorList(sm, &list);
    const ASensor *accel = ASensorManager_getDefaultSensor(sm, ASENSOR_TYPE_ACCELEROMETER);
    if (!accel) return out(env, "no accelerometer");
    ALooper *looper = ALooper_prepare(ALOOPER_PREPARE_ALLOW_NON_CALLBACKS);
    sensorQueue = ASensorManager_createEventQueue(sm, looper, 3, NULL, NULL);
    int enabled = ASensorEventQueue_enableSensor(sensorQueue, accel);
    int rate = ASensorEventQueue_setEventRate(sensorQueue, accel, 20000);
    char r[256];
    snprintf(r, sizeof r, "sensors=%d type=%d name=%s enabled=%d rate=%d", count, ASensor_getType(accel), ASensor_getName(accel), enabled, rate);
    return out(env, r);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_sensorRead(JNIEnv *env, jclass c) {
    int ident = ALooper_pollOnce(0, NULL, NULL, NULL);
    ASensorEvent events[8];
    ssize_t n = ASensorEventQueue_getEvents(sensorQueue, events, 8);
    char r[256];
    if (n <= 0) snprintf(r, sizeof r, "ident=%d events=%zd", ident, n);
    else snprintf(r, sizeof r, "ident=%d events=%zd type=%d x=%.1f y=%.1f z=%.1f timestamp=%lld", ident, n, events[0].type,
                  events[0].acceleration.x, events[0].acceleration.y, events[0].acceleration.z, (long long)events[0].timestamp);
    int disabled = ASensorEventQueue_disableSensor(sensorQueue, ASensorManager_getDefaultSensor(ASensorManager_getInstanceForPackage("dev.motu.probe"), ASENSOR_TYPE_ACCELEROMETER));
    ASensorManager_destroyEventQueue(ASensorManager_getInstanceForPackage("dev.motu.probe"), sensorQueue);
    char r2[300];
    snprintf(r2, sizeof r2, "%s disabled=%d", r, disabled);
    return out(env, r2);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_motion(JNIEnv *env, jclass c, jobject motion, jobject key) {
    const AInputEvent *m = AMotionEvent_fromJava(env, motion);
    const AInputEvent *k = AKeyEvent_fromJava(env, key);
    char r[300];
    snprintf(r, sizeof r, "type=%d action=%d pointers=%zu x=%.1f y=%.1f pressure=%.1f downTimeNs=%lld key=%d keyType=%d keyAction=%d",
             AInputEvent_getType(m), AMotionEvent_getAction(m), AMotionEvent_getPointerCount(m), AMotionEvent_getX(m, 0),
             AMotionEvent_getY(m, 0), AMotionEvent_getPressure(m, 0), (long long)AMotionEvent_getDownTime(m),
             AKeyEvent_getKeyCode(k), AInputEvent_getType(k), AKeyEvent_getAction(k));
    AInputEvent_release(m);
    AInputEvent_release(k);
    return out(env, r);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_window(JNIEnv *env, jclass c, jobject surface) {
    ANativeWindow *w = ANativeWindow_fromSurface(env, surface);
    ANativeWindow *again = ANativeWindow_fromSurface(env, surface);
    int width = ANativeWindow_getWidth(w), height = ANativeWindow_getHeight(w);
    ANativeWindow_Buffer buffer;
    int locked = ANativeWindow_lock(w, &buffer, NULL);
    if (locked == 0) for (int i = 0; i < buffer.stride * buffer.height; i++) ((uint32_t *)buffer.bits)[i] = 0xff0000ffu; // red: R first in memory
    int posted = locked == 0 ? ANativeWindow_unlockAndPost(w) : -99;
    int geometry = ANativeWindow_setBuffersGeometry(w, 8, 4, WINDOW_FORMAT_RGB_565);
    char r[256];
    snprintf(r, sizeof r, "same=%d width=%d height=%d locked=%d stride=%d posted=%d geometry=%d resized=%dx%d format=%d",
             w == again, width, height, locked, locked == 0 ? buffer.stride : -1, posted, geometry,
             ANativeWindow_getWidth(w), ANativeWindow_getHeight(w), ANativeWindow_getFormat(w));
    ANativeWindow_release(again);
    ANativeWindow_release(w);
    return out(env, r);
}

// GL on a SurfaceView, as a game's render thread does it: EGL on the window, clear to blue, swap.
JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_gl(JNIEnv *env, jclass c, jobject surface) {
    char r[256];
    EGLDisplay d = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    EGLint major = 0, minor = 0;
    if (!eglInitialize(d, &major, &minor)) return out(env, "no display");
    const EGLint want[] = { EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT, EGL_SURFACE_TYPE, EGL_WINDOW_BIT,
                            EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE };
    EGLConfig config; EGLint n = 0;
    if (!eglChooseConfig(d, want, &config, 1, &n) || n < 1) { snprintf(r, sizeof r, "no config: 0x%x", eglGetError()); return out(env, r); }
    EGLint visual = 0, type = 0;
    eglGetConfigAttrib(d, config, EGL_NATIVE_VISUAL_ID, &visual);
    eglGetConfigAttrib(d, config, EGL_SURFACE_TYPE, &type);
    ANativeWindow *w = ANativeWindow_fromSurface(env, surface);
    ANativeWindow_setBuffersGeometry(w, 0, 0, visual);
    const EGLint es3[] = { EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE };
    EGLContext ctx = eglCreateContext(d, config, EGL_NO_CONTEXT, es3);
    EGLSurface s = eglCreateWindowSurface(d, config, w, NULL);
    if (ctx == EGL_NO_CONTEXT || s == EGL_NO_SURFACE) { snprintf(r, sizeof r, "no surface: 0x%x", eglGetError()); return out(env, r); }
    eglMakeCurrent(d, s, s, ctx);
    EGLint width = 0, height = 0;
    eglQuerySurface(d, s, EGL_WIDTH, &width);
    eglQuerySurface(d, s, EGL_HEIGHT, &height);
    glClearColor(0, 0, 1, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    EGLBoolean swapped = eglSwapBuffers(d, s);
    snprintf(r, sizeof r, "egl=%d.%d visual=%d window=%d size=%dx%d swapped=%d gl=%s", major, minor, visual,
             (type & EGL_WINDOW_BIT) != 0, width, height, swapped, (const char *)glGetString(GL_VERSION));
    eglMakeCurrent(d, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    eglDestroySurface(d, s);
    eglDestroyContext(d, ctx);
    ANativeWindow_release(w);
    return out(env, r);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_env(JNIEnv *env, jclass c, jstring name) {
    const char *n = (*env)->GetStringUTFChars(env, name, NULL);
    const char *v = getenv(n);
    (*env)->ReleaseStringUTFChars(env, name, n);
    return v ? (*env)->NewStringUTF(env, v) : NULL;
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_finish(JNIEnv *env, jclass c, jobject activity) {
    ANativeActivity a = { .clazz = activity };
    ANativeActivity_setWindowFlags(&a, 0x80 /* KEEP_SCREEN_ON */, 0);
    ANativeActivity_finish(&a);
    return out(env, "asked");
}

// ---- AChoreographer: posted from a thread with a looper, polled there once the main thread has drawn a frame.

static int64_t frame64, vsyncFrame, vsyncId, vsyncExpected, ratePeriod, mainFrame;
static int frames, vsyncs, rates, timelines;
static void onFrame64(int64_t t, void *data) { frame64 = t; frames++; }
static void onVsync(const AChoreographerFrameCallbackData *d, void *data) {
    vsyncFrame = AChoreographerFrameCallbackData_getFrameTimeNanos(d);
    timelines = (int)AChoreographerFrameCallbackData_getFrameTimelinesLength(d);
    size_t i = AChoreographerFrameCallbackData_getPreferredFrameTimelineIndex(d);
    vsyncId = AChoreographerFrameCallbackData_getFrameTimelineVsyncId(d, i);
    vsyncExpected = AChoreographerFrameCallbackData_getFrameTimelineExpectedPresentationTimeNanos(d, i);
    vsyncs++;
}
static void onRate(int64_t period, void *data) { ratePeriod = period; rates++; }
static void onMainFrame(int64_t t, void *data) { mainFrame = t; }

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_choreographerPost(JNIEnv *env, jclass c) {
    AChoreographer *none = AChoreographer_getInstance(); // no looper on this thread yet: none, as on Android
    ALooper_prepare(0);
    AChoreographer *ch = AChoreographer_getInstance();
    AChoreographer_postFrameCallback64(ch, onFrame64, NULL);
    AChoreographer_postVsyncCallback(ch, onVsync, NULL);
    AChoreographer_registerRefreshRateCallback(ch, onRate, NULL);
    AChoreographer_registerRefreshRateCallback(ch, onRate, NULL); // twice: registered once
    char r[128];
    snprintf(r, sizeof r, "none=%d instance=%d same=%d", none == NULL, ch != NULL, ch == AChoreographer_getInstance());
    return out(env, r);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_choreographerPoll(JNIEnv *env, jclass c) {
    for (int i = 0; i < 100 && (frames == 0 || vsyncs == 0 || rates == 0); i++) ALooper_pollOnce(50, NULL, NULL, NULL);
    AChoreographer_unregisterRefreshRateCallback(AChoreographer_getInstance(), onRate, NULL);
    char r[256];
    snprintf(r, sizeof r, "frames=%d vsyncs=%d rates=%d frame=%lld sameFrame=%d timelines=%d vsyncId=%d presentAfter=%lld period=%lld",
             frames, vsyncs, rates, (long long)frame64, frame64 == vsyncFrame, timelines, vsyncId != 0,
             (long long)(vsyncExpected - vsyncFrame), (long long)ratePeriod);
    return out(env, r);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_choreographerMain(JNIEnv *env, jclass c) {
    AChoreographer *ch = AChoreographer_getInstance();
    if (ch) AChoreographer_postFrameCallback64(ch, onMainFrame, NULL);
    return out(env, ch ? "instance=1" : "instance=0");
}

JNIEXPORT jlong JNICALL Java_dev_motu_android_NdkProbe_choreographerMainFrame(JNIEnv *env, jclass c) { return mainFrame; }

// ---- AndroidBitmap: read the first pixel, write the second, as an image library does.

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_bitmap(JNIEnv *env, jclass c, jobject bitmap) {
    AndroidBitmapInfo info;
    int got = AndroidBitmap_getInfo(env, bitmap, &info);
    int32_t space = AndroidBitmap_getDataSpace(env, bitmap);
    uint8_t *p = NULL;
    int locked = AndroidBitmap_lockPixels(env, bitmap, (void **)&p);
    char r[256];
    if (locked != ANDROID_BITMAP_RESULT_SUCCESS) { snprintf(r, sizeof r, "got=%d locked=%d", got, locked); return out(env, r); }
    uint8_t *again = NULL;
    AndroidBitmap_lockPixels(env, bitmap, (void **)&again); // nested: the same pixels
    AndroidBitmap_unlockPixels(env, bitmap);
    int first[4] = { p[0], p[1], p[2], p[3] };
    p[4] = 0x11; p[5] = 0x22; p[6] = 0x33; p[7] = 0xff;
    int unlocked = AndroidBitmap_unlockPixels(env, bitmap);
    int notLocked = AndroidBitmap_unlockPixels(env, bitmap);
    snprintf(r, sizeof r, "got=%d width=%u height=%u stride=%u format=%d flags=%u dataspace=%d locked=%d same=%d px0=%02x%02x%02x%02x unlocked=%d notLocked=%d",
             got, info.width, info.height, info.stride, info.format, info.flags, space, locked, again == p,
             first[0], first[1], first[2], first[3], unlocked, notLocked);
    return out(env, r);
}

typedef struct { uint8_t *bytes; size_t size; } Sink;
static bool sink(void *context, const void *data, size_t size) {
    Sink *s = context;
    s->bytes = realloc(s->bytes, s->size + size);
    memcpy(s->bytes + s->size, data, size);
    s->size += size;
    return true;
}

/** A 2x1 RGBA image (red, then half-transparent blue), as PNG. */
JNIEXPORT jbyteArray JNICALL Java_dev_motu_android_NdkProbe_compress(JNIEnv *env, jclass c) {
    uint8_t pixels[8] = { 0xff, 0, 0, 0xff, 0, 0, 0x80, 0x80 };
    AndroidBitmapInfo info = { .width = 2, .height = 1, .stride = 8, .format = ANDROID_BITMAP_FORMAT_RGBA_8888,
                               .flags = ANDROID_BITMAP_FLAGS_ALPHA_PREMUL };
    Sink s = { NULL, 0 };
    int r = AndroidBitmap_compress(&info, ADATASPACE_SRGB, pixels, ANDROID_BITMAP_COMPRESS_FORMAT_PNG, 100, &s, sink);
    if (r != ANDROID_BITMAP_RESULT_SUCCESS) { free(s.bytes); return NULL; }
    jbyteArray a = (*env)->NewByteArray(env, (jsize)s.size);
    (*env)->SetByteArrayRegion(env, a, 0, (jsize)s.size, (const jbyte *)s.bytes);
    free(s.bytes);
    return a;
}

// ---- audio: a tone through AAudio and OpenSL ES, as a game's mixer plays one.

static int64_t probeNowMs(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000 + t.tv_nsec / 1000000; }

static int64_t callbackFrames;
static int toneCallbacks;
static aaudio_data_callback_result_t tone(AAudioStream *s, void *user, void *data, int32_t frames) {
    float *out = data;
    for (int32_t i = 0; i < frames; i++) {
        float v = 0.5f * sinf((float)(callbackFrames + i) * 440.f * 2.f * 3.14159265f / 48000.f);
        out[2 * i] = v; out[2 * i + 1] = v;
    }
    callbackFrames += frames;
    toneCallbacks++;
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_aaudioCallback(JNIEnv *env, jclass c, jint ms) {
    AAudioStreamBuilder *b;
    AAudio_createStreamBuilder(&b);
    AAudioStreamBuilder_setPerformanceMode(b, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
    AAudioStreamBuilder_setChannelCount(b, 2);
    AAudioStreamBuilder_setDataCallback(b, tone, NULL);
    AAudioStream *s = NULL;
    int opened = AAudioStreamBuilder_openStream(b, &s);
    AAudioStreamBuilder_delete(b);
    char r[400];
    if (opened != AAUDIO_OK) { snprintf(r, sizeof r, "opened=%s", AAudio_convertResultToText(opened)); return out(env, r); }
    int32_t rate = AAudioStream_getSampleRate(s), format = AAudioStream_getFormat(s), burst = AAudioStream_getFramesPerBurst(s);
    callbackFrames = 0; toneCallbacks = 0;
    int started = AAudioStream_requestStart(s);
    aaudio_stream_state_t next;
    AAudioStream_waitForStateChange(s, AAUDIO_STREAM_STATE_STARTING, &next, 100000000);
    int64_t t0 = probeNowMs();
    usleep(ms * 1000);
    int64_t position = 0, when = 0;
    int stamped = AAudioStream_getTimestamp(s, CLOCK_MONOTONIC, &position, &when);
    int64_t elapsed = probeNowMs() - t0;
    int stopped = AAudioStream_requestStop(s);
    int32_t state = AAudioStream_getState(s);
    int write = AAudioStream_write(s, r, 1, 0); // a callback stream is fed by its callback only
    snprintf(r, sizeof r, "opened=0 rate=%d format=%d burst=%d started=%d state=%s elapsedMs=%lld callbackFrames=%lld callbacks=%d "
             "stamped=%d position=%lld stopped=%d stoppedState=%s write=%s",
             rate, format, burst, started, AAudio_convertStreamStateToText(next), (long long)elapsed, (long long)callbackFrames, toneCallbacks,
             stamped, (long long)position, stopped, AAudio_convertStreamStateToText(state), AAudio_convertResultToText(write));
    AAudioStream_close(s);
    return out(env, r);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_aaudioWrite(JNIEnv *env, jclass c, jint frames) {
    AAudioStreamBuilder *b;
    AAudio_createStreamBuilder(&b);
    AAudioStreamBuilder_setSampleRate(b, 48000);
    AAudioStreamBuilder_setChannelCount(b, 1);
    AAudioStreamBuilder_setFormat(b, AAUDIO_FORMAT_PCM_I16);
    AAudioStream *s = NULL;
    AAudioStreamBuilder_openStream(b, &s);
    AAudioStreamBuilder_setDirection(b, AAUDIO_DIRECTION_INPUT);
    AAudioStream *mic = NULL;
    int input = AAudioStreamBuilder_openStream(b, &mic);
    AAudioStreamBuilder_delete(b);
    int16_t *pcm = calloc(frames, sizeof *pcm);
    for (int i = 0; i < frames; i++) pcm[i] = (int16_t)(8192 * sinf(i * 440.f * 2.f * 3.14159265f / 48000.f));
    int32_t capacity = AAudioStream_getBufferSizeInFrames(s);
    int primed = AAudioStream_write(s, pcm, frames, 0); // not started: only the buffer's room is taken, without waiting
    AAudioStream_requestStart(s);
    int64_t t0 = probeNowMs();
    int rest = AAudioStream_write(s, pcm + primed, frames - primed, 2000000000LL);
    int64_t took = probeNowMs() - t0;
    char r[300];
    snprintf(r, sizeof r, "capacity=%d primed=%d rest=%d tookMs=%lld written=%lld input=%s", capacity, primed, rest, (long long)took,
             (long long)AAudioStream_getFramesWritten(s), AAudio_convertResultToText(input));
    AAudioStream_requestStop(s);
    AAudioStream_close(s);
    free(pcm);
    return out(env, r);
}

static int16_t slBuffers[2][882 * 2]; // 20 ms of 44.1 kHz stereo each
static int slCallbacks, slTarget;
static int64_t slPhase;
static void slFill(int16_t *b) {
    for (int i = 0; i < 882; i++, slPhase++) { int16_t v = (int16_t)(16384 * sinf(slPhase * 440.f * 2.f * 3.14159265f / 44100.f)); b[2 * i] = v; b[2 * i + 1] = v; }
}
static void slDone(SLAndroidSimpleBufferQueueItf q, void *ctx) {
    slCallbacks++;
    if (slCallbacks + 1 < slTarget) { int16_t *b = slBuffers[slCallbacks % 2]; slFill(b); (*q)->Enqueue(q, b, sizeof slBuffers[0]); }
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_opensles(JNIEnv *env, jclass c, jint buffers) {
    char r[500];
    SLObjectItf engine, second, mix, player, decoder;
    SLresult made = slCreateEngine(&engine, 0, NULL, 0, NULL, NULL);
    SLresult twice = slCreateEngine(&second, 0, NULL, 0, NULL, NULL); // one engine per process
    SLEngineItf e;
    SLresult early = (*engine)->GetInterface(engine, SL_IID_ENGINE, &e); // before Realize
    (*engine)->Realize(engine, SL_BOOLEAN_FALSE);
    (*engine)->GetInterface(engine, SL_IID_ENGINE, &e);
    (*e)->CreateOutputMix(e, &mix, 0, NULL, NULL);
    (*mix)->Realize(mix, SL_BOOLEAN_FALSE);

    SLDataLocator_AndroidSimpleBufferQueue queue = { SL_DATALOCATOR_ANDROIDSIMPLEBUFFERQUEUE, 2 };
    SLDataFormat_PCM pcm = { SL_DATAFORMAT_PCM, 2, SL_SAMPLINGRATE_44_1, SL_PCMSAMPLEFORMAT_FIXED_16, SL_PCMSAMPLEFORMAT_FIXED_16,
                             SL_SPEAKER_FRONT_LEFT | SL_SPEAKER_FRONT_RIGHT, SL_BYTEORDER_LITTLEENDIAN };
    SLDataSource src = { &queue, &pcm };
    SLDataLocator_OutputMix toMix = { SL_DATALOCATOR_OUTPUTMIX, mix };
    SLDataSink sink = { &toMix, NULL };
    const SLInterfaceID ids[] = { SL_IID_ANDROIDSIMPLEBUFFERQUEUE, SL_IID_ANDROIDCONFIGURATION };
    const SLboolean req[] = { SL_BOOLEAN_TRUE, SL_BOOLEAN_FALSE };
    SLresult created = (*e)->CreateAudioPlayer(e, &player, &src, &sink, 2, ids, req);
    SLAndroidConfigurationItf config;
    SLresult configured = (*player)->GetInterface(player, SL_IID_ANDROIDCONFIGURATION, &config); // before Realize, as Android allows
    if (configured == SL_RESULT_SUCCESS) {
        SLuint32 mode = SL_ANDROID_PERFORMANCE_LATENCY;
        configured = (*config)->SetConfiguration(config, SL_ANDROID_KEY_PERFORMANCE_MODE, &mode, sizeof mode);
    }
    (*player)->Realize(player, SL_BOOLEAN_FALSE);
    SLuint32 late = SL_ANDROID_PERFORMANCE_NONE;
    SLresult reconfigured = (*config)->SetConfiguration(config, SL_ANDROID_KEY_PERFORMANCE_MODE, &late, sizeof late); // after: refused
    SLPlayItf play; SLAndroidSimpleBufferQueueItf q; SLVolumeItf volume;
    (*player)->GetInterface(player, SL_IID_PLAY, &play);
    (*player)->GetInterface(player, SL_IID_ANDROIDSIMPLEBUFFERQUEUE, &q);
    SLresult unrequested = (*player)->GetInterface(player, SL_IID_VOLUME, &volume);
    (*q)->RegisterCallback(q, slDone, NULL);
    slCallbacks = 0; slTarget = buffers; slPhase = 0;
    slFill(slBuffers[0]); (*q)->Enqueue(q, slBuffers[0], sizeof slBuffers[0]);
    slFill(slBuffers[1]); (*q)->Enqueue(q, slBuffers[1], sizeof slBuffers[1]);
    int64_t t0 = probeNowMs();
    (*play)->SetPlayState(play, SL_PLAYSTATE_PLAYING);
    while (slCallbacks < buffers && probeNowMs() - t0 < 5000) usleep(2000);
    int64_t took = probeNowMs() - t0;
    SLmillisecond position;
    (*play)->GetPosition(play, &position);
    SLAndroidSimpleBufferQueueState state;
    (*q)->GetState(q, &state);
    (*play)->SetPlayState(play, SL_PLAYSTATE_STOPPED);

    SLDataLocator_URI uri = { SL_DATALOCATOR_URI, (SLchar *)"file:///sdcard/music.mp3" };
    SLDataFormat_MIME mime = { SL_DATAFORMAT_MIME, NULL, SL_CONTAINERTYPE_UNSPECIFIED };
    SLDataSource fromUri = { &uri, &mime };
    SLresult decode = (*e)->CreateAudioPlayer(e, &decoder, &fromUri, &sink, 0, NULL, NULL);

    snprintf(r, sizeof r, "made=%u twice=%u early=%u created=%u configured=%u reconfigured=%u unrequested=%u callbacks=%d index=%u tookMs=%lld positionMs=%u decode=%u",
             made, twice, early, created, configured, reconfigured, unrequested, slCallbacks, state.index, (long long)took, position, decode);
    (*player)->Destroy(player);
    (*mix)->Destroy(mix);
    (*engine)->Destroy(engine);
    return out(env, r);
}

// strerror_r as bionic declares it (POSIX: an int, the message written to buf), whole and truncated.
JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_strerror(JNIEnv *env, jclass c) {
    char whole[64] = "", cut[4] = "";
    int full = strerror_r(EPERM, whole, sizeof whole);
    int small = strerror_r(EPERM, cut, sizeof cut);
    char r[160];
    snprintf(r, sizeof r, "%d %s | %d %s", full, whole, small, cut);
    return (*env)->NewStringUTF(env, r);
}
