// libjnigraphics: AndroidBitmap_* over the app's own android.graphics.Bitmap. Info, data space and encoding
// are the Bitmap's (its Config, its ColorSpace, Bitmap.compress — Skia's encoders in the renderer).
//
// Pixels are the one place this is not the device's mechanism. On Android, lockPixels hands out the
// Bitmap's own memory; the renderer's graphics runtime does not export a way to reach it (no ABitmap_*),
// so lockPixels copies the Bitmap's pixels into native memory (Bitmap.copyPixelsToBuffer, through a direct
// buffer, no Java copy) and unlockPixels copies them back (copyPixelsFromBuffer, which also bumps the
// generation id, as notifyPixelsChanged does). What an app writes between the two lands in the Bitmap at
// unlock, which is when Android requires it to be visible to anyone else.
#include "ndk.h"

#include <pthread.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

typedef struct { uint32_t width, height, stride; int32_t format; uint32_t flags; } AndroidBitmapInfo;
typedef bool (*AndroidBitmap_CompressWriteFunc)(void *userContext, const void *data, size_t size);
typedef struct AHardwareBuffer AHardwareBuffer;

enum { SUCCESS = 0, BAD_PARAMETER = -1, JNI_EXCEPTION = -2, ALLOCATION_FAILED = -3 };

// A lock: the Bitmap it holds and the native copy of its pixels. Locking a locked bitmap again (from
// the same code, or another thread) hands out the same pixels; the last unlock writes them back.
typedef struct Lock { jobject bitmap; int32_t format; void *pixels; size_t size; int count; struct Lock *next; } Lock;
static Lock *locks;
static pthread_mutex_t locksLock = PTHREAD_MUTEX_INITIALIZER;

/** Ndk.bitmapInfo: width, height, row bytes, format, flags — or null when [bitmap] is not one. */
static int info(JNIEnv *env, jobject bitmap, AndroidBitmapInfo *out) {
    if (!env || !bitmap) return BAD_PARAMETER;
    static jmethodID m;
    if (!m) m = motu_static(env, "bitmapInfo", "(Ljava/lang/Object;)[I");
    jintArray a = m ? (*env)->CallStaticObjectMethod(env, motu_ndk(), m, bitmap) : NULL;
    if (motu_failed(env)) return JNI_EXCEPTION;
    if (!a) return BAD_PARAMETER;
    jint v[5];
    (*env)->GetIntArrayRegion(env, a, 0, 5, v);
    (*env)->DeleteLocalRef(env, a);
    *out = (AndroidBitmapInfo){ (uint32_t)v[0], (uint32_t)v[1], (uint32_t)v[2], v[3], (uint32_t)v[4] };
    return SUCCESS;
}

int AndroidBitmap_getInfo(JNIEnv *env, jobject bitmap, AndroidBitmapInfo *out) {
    AndroidBitmapInfo i;
    int r = info(env, bitmap, &i);
    if (r == SUCCESS && out) *out = i;
    return r;
}

int32_t AndroidBitmap_getDataSpace(JNIEnv *env, jobject bitmap) {
    if (!env || !bitmap) return 0;
    static jmethodID m;
    if (!m) m = motu_static(env, "bitmapDataSpace", "(Ljava/lang/Object;)I");
    jint d = m ? (*env)->CallStaticIntMethod(env, motu_ndk(), m, bitmap) : 0;
    return motu_failed(env) ? 0 : d;
}

/** The host's Skia keeps ARGB_8888 B first; Android's RGBA_8888 is R first, as the app's code expects. */
static int swapsRB(JNIEnv *env) {
    static int known = -1;
    if (known < 0) {
        jmethodID m = motu_static(env, "bitmapSwapsRB", "()Z");
        known = m && (*env)->CallStaticBooleanMethod(env, motu_ndk(), m) && !motu_failed(env);
    }
    return known;
}

static void swapRB(uint8_t *p, size_t size) {
    for (uint8_t *end = p + size - size % 4; p < end; p += 4) { uint8_t t = p[0]; p[0] = p[2]; p[2] = t; }
}

/** Ndk.bitmapPixels: the Bitmap's pixels into [pixels] (toBitmap false), or [pixels] into the Bitmap. */
static int copy(JNIEnv *env, jobject bitmap, int32_t format, void *pixels, size_t size, jboolean toBitmap) {
    int swap = format == 1 /* RGBA_8888 */ && swapsRB(env);
    if (swap && toBitmap) swapRB(pixels, size); // the copy is dropped after: no need to swap back
    static jmethodID m;
    if (!m) m = motu_static(env, "bitmapPixels", "(Ljava/lang/Object;Ljava/nio/ByteBuffer;Z)Z");
    jobject buffer = (*env)->NewDirectByteBuffer(env, pixels, (jlong)size);
    if (!buffer) { motu_failed(env); return ALLOCATION_FAILED; }
    jboolean ok = m ? (*env)->CallStaticBooleanMethod(env, motu_ndk(), m, bitmap, buffer, toBitmap) : JNI_FALSE;
    (*env)->DeleteLocalRef(env, buffer);
    if (motu_failed(env)) return JNI_EXCEPTION;
    if (!ok) return BAD_PARAMETER;
    if (swap && !toBitmap) swapRB(pixels, size);
    return SUCCESS;
}

int AndroidBitmap_lockPixels(JNIEnv *env, jobject bitmap, void **addrPtr) {
    AndroidBitmapInfo i;
    int r = info(env, bitmap, &i);
    if (r != SUCCESS) return r;
    if (i.flags & (1u << 31)) return BAD_PARAMETER; // a HARDWARE bitmap has no pixels to lock, as on Android
    pthread_mutex_lock(&locksLock);
    for (Lock *l = locks; l; l = l->next) if ((*env)->IsSameObject(env, l->bitmap, bitmap)) {
        l->count++;
        if (addrPtr) *addrPtr = l->pixels;
        pthread_mutex_unlock(&locksLock);
        return SUCCESS;
    }
    pthread_mutex_unlock(&locksLock);
    size_t size = (size_t)i.stride * i.height;
    void *pixels = malloc(size ? size : 1);
    if (!pixels) return ALLOCATION_FAILED;
    r = copy(env, bitmap, i.format, pixels, size, JNI_FALSE);
    if (r != SUCCESS) { free(pixels); return r; }
    Lock *l = malloc(sizeof *l);
    *l = (Lock){ (*env)->NewGlobalRef(env, bitmap), i.format, pixels, size, 1, NULL };
    pthread_mutex_lock(&locksLock);
    l->next = locks;
    locks = l;
    pthread_mutex_unlock(&locksLock);
    if (addrPtr) *addrPtr = pixels;
    return SUCCESS;
}

int AndroidBitmap_unlockPixels(JNIEnv *env, jobject bitmap) {
    if (!env || !bitmap) return BAD_PARAMETER;
    pthread_mutex_lock(&locksLock);
    Lock *l = NULL;
    for (Lock **p = &locks; *p; p = &(*p)->next) if ((*env)->IsSameObject(env, (*p)->bitmap, bitmap)) {
        if (--(*p)->count == 0) { l = *p; *p = l->next; }
        else { pthread_mutex_unlock(&locksLock); return SUCCESS; }
        break;
    }
    pthread_mutex_unlock(&locksLock);
    if (!l) return BAD_PARAMETER; // never locked: Android's answer too
    int r = copy(env, l->bitmap, l->format, l->pixels, l->size, JNI_TRUE);
    (*env)->DeleteGlobalRef(env, l->bitmap);
    free(l->pixels);
    free(l);
    return r;
}

/** Bitmap.compress over [pixels], through a Bitmap made of them: Ndk.bitmapCompress returns the encoded bytes. */
int AndroidBitmap_compress(const AndroidBitmapInfo *i, int32_t dataspace, const void *pixels, int32_t format,
                           int32_t quality, void *userContext, AndroidBitmap_CompressWriteFunc fn) {
    JNIEnv *env = motu_env();
    if (!env || !i || !pixels || !fn || quality < 0 || quality > 100) return BAD_PARAMETER;
    static jmethodID m;
    if (!m) m = motu_static(env, "bitmapCompress", "([IILjava/nio/ByteBuffer;II)[B");
    jint v[5] = { (jint)i->width, (jint)i->height, (jint)i->stride, i->format, (jint)i->flags };
    jintArray a = (*env)->NewIntArray(env, 5);
    (*env)->SetIntArrayRegion(env, a, 0, 5, v);
    jobject buffer = (*env)->NewDirectByteBuffer(env, (void *)pixels, (jlong)i->stride * i->height);
    jbyteArray bytes = m && buffer ? (*env)->CallStaticObjectMethod(env, motu_ndk(), m, a, dataspace, buffer, format, quality) : NULL;
    (*env)->DeleteLocalRef(env, a);
    if (buffer) (*env)->DeleteLocalRef(env, buffer);
    if (motu_failed(env)) return JNI_EXCEPTION;
    if (!bytes) return BAD_PARAMETER;
    jsize n = (*env)->GetArrayLength(env, bytes);
    jbyte *data = (*env)->GetByteArrayElements(env, bytes, NULL);
    bool written = fn(userContext, data, (size_t)n);
    (*env)->ReleaseByteArrayElements(env, bytes, data, JNI_ABORT);
    (*env)->DeleteLocalRef(env, bytes);
    return written ? SUCCESS : JNI_EXCEPTION; // the writer refused the bytes: the encoding failed
}

/** No bitmap here is backed by a hardware buffer. */
int AndroidBitmap_getHardwareBuffer(JNIEnv *env, jobject bitmap, AHardwareBuffer **outBuffer) {
    (void)env; (void)bitmap;
    if (outBuffer) *outBuffer = NULL;
    return BAD_PARAMETER;
}

NDK_EXPORT(AndroidBitmap_getInfo) NDK_EXPORT(AndroidBitmap_getDataSpace)
NDK_EXPORT(AndroidBitmap_lockPixels) NDK_EXPORT(AndroidBitmap_unlockPixels)
NDK_EXPORT(AndroidBitmap_compress) NDK_EXPORT(AndroidBitmap_getHardwareBuffer)
