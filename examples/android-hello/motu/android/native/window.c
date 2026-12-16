// ANativeWindow over the renderer's own android.view.Surface, and ANativeActivity's calls back into its
// Activity. The CPU path (lock / unlockAndPost) posts through Surface.lockCanvas / unlockCanvasAndPost, the
// framework's own (the Surface is a SurfaceView's queue, given by the renderer's SurfaceLayers); a window
// handed to EGL is posted the same way, frame by frame, by egl.c.
#include "ndk.h"

#include <pthread.h>
#include <stdlib.h>
#include <string.h>

enum { FORMAT_RGBA_8888 = 1, FORMAT_RGBX_8888 = 2, FORMAT_RGB_565 = 4 };

typedef struct ANativeWindow {
    int refs;
    jobject surface;
    int32_t width, height, format; // setBuffersGeometry's, 0 = the surface's own
    void *bits; int32_t lockedWidth, lockedHeight, lockedFormat;
    struct ANativeWindow *next;
} ANativeWindow;

typedef struct { int32_t width, height, stride, format; void *bits; uint32_t reserved[6]; } ANativeWindow_Buffer;
typedef struct { int32_t left, top, right, bottom; } ARect;

static ANativeWindow *windows;
static pthread_mutex_t windowsLock = PTHREAD_MUTEX_INITIALIZER;

// One native window per Surface, acquired once more per call, as on Android.
ANativeWindow *ANativeWindow_fromSurface(JNIEnv *env, jobject surface) {
    if (!surface) return NULL;
    pthread_mutex_lock(&windowsLock);
    ANativeWindow *w = windows;
    while (w && !(*env)->IsSameObject(env, w->surface, surface)) w = w->next;
    if (w) w->refs++;
    else {
        w = calloc(1, sizeof *w);
        w->refs = 1;
        w->surface = (*env)->NewGlobalRef(env, surface);
        w->next = windows;
        windows = w;
    }
    pthread_mutex_unlock(&windowsLock);
    return w;
}

jobject ANativeWindow_toSurface(JNIEnv *env, ANativeWindow *w) { return w ? (*env)->NewLocalRef(env, w->surface) : NULL; }

void ANativeWindow_acquire(ANativeWindow *w) {
    pthread_mutex_lock(&windowsLock); w->refs++; pthread_mutex_unlock(&windowsLock);
}

void ANativeWindow_release(ANativeWindow *w) {
    pthread_mutex_lock(&windowsLock);
    if (--w->refs > 0) { pthread_mutex_unlock(&windowsLock); return; }
    ANativeWindow **at = &windows;
    while (*at && *at != w) at = &(*at)->next;
    if (*at) *at = w->next;
    pthread_mutex_unlock(&windowsLock);
    JNIEnv *env = motu_env();
    if (env) (*env)->DeleteGlobalRef(env, w->surface);
    free(w->bits);
    free(w);
}

/** The surface's own size: whoever made the Surface (its SurfaceView) knows it. {-1, -1} when nobody does. */
static void surfaceSize(ANativeWindow *w, int32_t *width, int32_t *height) {
    *width = *height = -1;
    JNIEnv *env = motu_env();
    if (!env) return;
    static jmethodID size;
    if (!size) size = motu_static(env, "surfaceSize", "(Landroid/view/Surface;)[I");
    jintArray a = (*env)->CallStaticObjectMethod(env, motu_ndk(), size, w->surface);
    if (motu_failed(env) || !a) return;
    jint v[2];
    (*env)->GetIntArrayRegion(env, a, 0, 2, v);
    (*env)->DeleteLocalRef(env, a);
    *width = v[0]; *height = v[1];
}

int32_t ANativeWindow_getWidth(ANativeWindow *w) { if (w->width) return w->width; int32_t x, y; surfaceSize(w, &x, &y); return x; }
int32_t ANativeWindow_getHeight(ANativeWindow *w) { if (w->height) return w->height; int32_t x, y; surfaceSize(w, &x, &y); return y; }
int32_t ANativeWindow_getFormat(ANativeWindow *w) { return w->format ? w->format : FORMAT_RGBA_8888; }

int32_t ANativeWindow_setBuffersGeometry(ANativeWindow *w, int32_t width, int32_t height, int32_t format) {
    if ((width == 0) != (height == 0)) return -22; // -EINVAL: both or neither
    w->width = width; w->height = height; w->format = format;
    return 0;
}

static int bytesPerPixel(int32_t format) { return format == FORMAT_RGB_565 ? 2 : 4; }

int32_t ANativeWindow_lock(ANativeWindow *w, ANativeWindow_Buffer *out, ARect *inOutDirty) {
    if (w->bits) return -22; // already locked
    int32_t width = ANativeWindow_getWidth(w), height = ANativeWindow_getHeight(w), format = ANativeWindow_getFormat(w);
    if (width <= 0 || height <= 0) return -19; // -ENODEV: the surface has no size (no view made it yet)
    w->bits = calloc((size_t)width * height, bytesPerPixel(format));
    w->lockedWidth = width; w->lockedHeight = height; w->lockedFormat = format;
    *out = (ANativeWindow_Buffer){ width, height, width, format, w->bits, {0} };
    if (inOutDirty) *inOutDirty = (ARect){ 0, 0, width, height }; // the whole buffer is new
    return 0;
}

// A buffer's bytes are Android's (RGBA_8888: R first); a Bitmap's are Skia's native order, which on
// the host build is B first. Asked once: whether the 32-bit formats need R and B swapped to post.
static int swapRB(JNIEnv *env) {
    static int known = -1;
    if (known < 0) {
        jmethodID m = motu_static(env, "bitmapSwapsRB", "()Z");
        known = m && (*env)->CallStaticBooleanMethod(env, motu_ndk(), m) && !motu_failed(env);
    }
    return known;
}

int32_t ANativeWindow_unlockAndPost(ANativeWindow *w) {
    if (!w->bits) return -22;
    JNIEnv *env = motu_env();
    int32_t r = -1;
    if (env) {
        if (w->lockedFormat != FORMAT_RGB_565 && swapRB(env)) {
            uint8_t *p = w->bits, *end = p + (size_t)w->lockedWidth * w->lockedHeight * 4;
            for (; p < end; p += 4) { uint8_t t = p[0]; p[0] = p[2]; p[2] = t; }
        }
        static jmethodID post;
        if (!post) post = motu_static(env, "post", "(Landroid/view/Surface;Ljava/nio/ByteBuffer;III)Z");
        jobject buf = (*env)->NewDirectByteBuffer(env, w->bits, (jlong)w->lockedWidth * w->lockedHeight * bytesPerPixel(w->lockedFormat));
        jboolean ok = (*env)->CallStaticBooleanMethod(env, motu_ndk(), post, w->surface, buf, w->lockedWidth, w->lockedHeight, w->lockedFormat);
        if (!motu_failed(env) && ok) r = 0;
        (*env)->DeleteLocalRef(env, buf);
    }
    free(w->bits);
    w->bits = NULL;
    return r;
}

NDK_EXPORT(ANativeWindow_fromSurface) NDK_EXPORT(ANativeWindow_toSurface) NDK_EXPORT(ANativeWindow_acquire)
NDK_EXPORT(ANativeWindow_release) NDK_EXPORT(ANativeWindow_getWidth) NDK_EXPORT(ANativeWindow_getHeight)
NDK_EXPORT(ANativeWindow_getFormat) NDK_EXPORT(ANativeWindow_setBuffersGeometry) NDK_EXPORT(ANativeWindow_lock)
NDK_EXPORT(ANativeWindow_unlockAndPost)

// ---- ANativeActivity: the struct NativeActivity hands its native code; `clazz` is the Activity. The calls
// are the Activity's own (finish, its window's flags, the soft keyboard), posted to the main thread as
// NativeActivity posts them.

typedef struct ANativeActivity {
    void *callbacks; JavaVM *vm; JNIEnv *env; jobject clazz;
    const char *internalDataPath, *externalDataPath; int32_t sdkVersion; void *instance;
    void *assetManager; const char *obbPath;
} ANativeActivity;

static void activityCall(ANativeActivity *a, const char *what, jint x, jint y) {
    JNIEnv *env = motu_env();
    if (!env || !a || !a->clazz) return;
    static jmethodID call;
    if (!call) call = motu_static(env, "activity", "(Landroid/app/Activity;Ljava/lang/String;II)V");
    jstring w = (*env)->NewStringUTF(env, what);
    (*env)->CallStaticVoidMethod(env, motu_ndk(), call, a->clazz, w, x, y);
    motu_failed(env);
    (*env)->DeleteLocalRef(env, w);
}

void ANativeActivity_finish(ANativeActivity *a) { activityCall(a, "finish", 0, 0); }
void ANativeActivity_setWindowFlags(ANativeActivity *a, uint32_t add, uint32_t remove) { activityCall(a, "windowFlags", (jint)add, (jint)remove); }
void ANativeActivity_setWindowFormat(ANativeActivity *a, int32_t format) { activityCall(a, "windowFormat", format, 0); }
void ANativeActivity_showSoftInput(ANativeActivity *a, uint32_t flags) { activityCall(a, "showSoftInput", (jint)flags, 0); }
void ANativeActivity_hideSoftInput(ANativeActivity *a, uint32_t flags) { activityCall(a, "hideSoftInput", (jint)flags, 0); }

NDK_EXPORT(ANativeActivity_finish) NDK_EXPORT(ANativeActivity_setWindowFlags) NDK_EXPORT(ANativeActivity_setWindowFormat)
NDK_EXPORT(ANativeActivity_showSoftInput) NDK_EXPORT(ANativeActivity_hideSoftInput)
