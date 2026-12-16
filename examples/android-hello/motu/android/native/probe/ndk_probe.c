// An Android library, built with the real NDK, that calls motu's NDK layer the way an app's native code does:
// System.loadLibrary("motu_ndk_probe") → bionic_translation's linker → libandroid/liblog → motu. Each probe
// reports what the NDK answered; NdkProbeTest holds it against what the renderer's Android says.
#include <android/asset_manager_jni.h>
#include <android/configuration.h>
#include <android/input.h>
#include <android/log.h>
#include <android/looper.h>
#include <android/native_activity.h>
#include <android/native_window_jni.h>
#include <android/sensor.h>
#include <EGL/egl.h>
#include <GLES3/gl3.h>
#include <jni.h>
#include <stdio.h>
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
