// motu's bridge from the renderer's JVM to an app's Android native libraries.
//
// The app's .so files are linked against Android's C library (bionic), so the desktop's loader cannot load
// them. motu's loader can (AOSP's bionic linker, native/loader.sh): it loads each Android library an app links
// as a stand-in for a host one — libc.so for glibc, liblog.so and libandroid.so for motu's NDK layer
// (libmotu_android.so) — with motu's NDK layer answering first where bionic's ABI differs from glibc's. This
// bridge starts the loader, opens the app's libraries through it, runs their JNI_OnLoad with this JVM, and binds
// their Java_* functions with RegisterNatives (the JVM cannot see libraries it did not load itself).
// Its Java side is dev.motu.android.NativeLibs, which System.loadLibrary reaches through motu's runner.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <jni.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void *(*b_dlopen)(const char *, int);
static void *(*b_dlsym)(void *, const char *);
static const char *(*b_dlerror)(void);

static jstring str(JNIEnv *env, const char *s) { return (*env)->NewStringUTF(env, s ? s : ""); }

#define UTF(js, c) const char *c = (*env)->GetStringUTFChars(env, js, 0)
#define UNUTF(js, c) (*env)->ReleaseStringUTFChars(env, js, c)

// init(loader, map, libPath, sdk, ndkLib, ndkClass, logClass): null, or why the loader could not start.
// The NDK layer is loaded GLOBAL first, so its `bionic_` names are found by the loader's first lookup; the
// loader GLOBAL too, so its `bionic_dlopen` & co. answer the app's libdl.
JNIEXPORT jstring JNICALL Java_dev_motu_android_NativeLibs_init(JNIEnv *env, jclass c, jstring loader, jstring map,
                                                               jstring libPath, jint sdk, jstring ndkLib, jclass ndkClass,
                                                               jclass logClass) {
    (void)c;
    if (b_dlopen) return NULL;
    UTF(loader, l); UTF(map, m); UTF(libPath, p); UTF(ndkLib, n);
    jstring err = NULL;
    void *ndk = dlopen(n, RTLD_NOW | RTLD_GLOBAL);
    void (*attach)(JNIEnv *, jclass, jclass) = ndk ? (void (*)(JNIEnv *, jclass, jclass))dlsym(ndk, "motu_ndk_attach") : NULL;
    if (!attach) err = str(env, ndk ? "motu_ndk_attach is missing" : dlerror());
    else {
        attach(env, ndkClass, logClass);
        void *h = dlopen(l, RTLD_NOW | RTLD_GLOBAL);
        const char *(*start)(const char *, const char *, int) = h ? (const char *(*)(const char *, const char *, int))dlsym(h, "motu_loader_start") : NULL;
        if (!h) err = str(env, dlerror());
        else if (!start) err = str(env, "not motu's loader (no motu_loader_start)");
        else {
            const char *why = start(m, p, sdk);
            if (why) err = str(env, why);
            else {
                b_dlopen = dlsym(h, "bionic_dlopen");
                b_dlsym = dlsym(h, "bionic_dlsym");
                b_dlerror = dlsym(h, "bionic_dlerror");
                if (!b_dlopen || !b_dlsym || !b_dlerror) { err = str(env, "the loader has no bionic_dlopen"); b_dlopen = NULL; }
            }
        }
    }
    UNUTF(loader, l); UNUTF(map, m); UNUTF(libPath, p); UNUTF(ndkLib, n);
    return err;
}

JNIEXPORT jlong JNICALL Java_dev_motu_android_NativeLibs_open(JNIEnv *env, jclass c, jstring path) {
    (void)c;
    UTF(path, p);
    void *h = b_dlopen(p, RTLD_NOW);
    UNUTF(path, p);
    return (jlong)(intptr_t)h;
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NativeLibs_error(JNIEnv *env, jclass c) {
    (void)c;
    return str(env, b_dlerror());
}

// JNI_OnLoad, called from inside a native method of a sandbox class: its FindClass sees the app's classes,
// as it does on Android from the class that called System.loadLibrary. -1: the library has none.
JNIEXPORT jint JNICALL Java_dev_motu_android_NativeLibs_onLoad(JNIEnv *env, jclass c, jlong handle) {
    (void)c;
    jint (*onload)(JavaVM *, void *) = (jint (*)(JavaVM *, void *))b_dlsym((void *)(intptr_t)handle, "JNI_OnLoad");
    if (!onload) return -1;
    JavaVM *vm; (*env)->GetJavaVM(env, &vm);
    return onload(vm, NULL);
}

// Binds one native method of `target` to the library's exported symbol.
JNIEXPORT jboolean JNICALL Java_dev_motu_android_NativeLibs_bind(JNIEnv *env, jclass c, jclass target, jstring name,
                                                                jstring sig, jlong handle, jstring symbol) {
    (void)c;
    UTF(name, n); UTF(sig, s); UTF(symbol, sym);
    void *fn = b_dlsym((void *)(intptr_t)handle, sym);
    jboolean ok = JNI_FALSE;
    if (fn) {
        JNINativeMethod m = { (char *)n, (char *)s, fn };
        ok = (*env)->RegisterNatives(env, target, &m, 1) == 0;
        if (!ok) (*env)->ExceptionClear(env);
    }
    UNUTF(name, n); UNUTF(sig, s); UNUTF(symbol, sym);
    return ok;
}

// ---- the process environment, for android.system.Os (ProcessEnv): libc's, which native code reads

#include <errno.h>
extern char **environ;

JNIEXPORT jint JNICALL Java_dev_motu_android_ProcessEnv_set(JNIEnv *env, jclass c, jstring name, jstring value, jboolean overwrite) {
    const char *n = (*env)->GetStringUTFChars(env, name, NULL), *v = (*env)->GetStringUTFChars(env, value, NULL);
    int r = setenv(n, v, overwrite) == 0 ? 0 : errno;
    (*env)->ReleaseStringUTFChars(env, value, v);
    (*env)->ReleaseStringUTFChars(env, name, n);
    return r;
}

JNIEXPORT jint JNICALL Java_dev_motu_android_ProcessEnv_unset(JNIEnv *env, jclass c, jstring name) {
    const char *n = (*env)->GetStringUTFChars(env, name, NULL);
    int r = unsetenv(n) == 0 ? 0 : errno;
    (*env)->ReleaseStringUTFChars(env, name, n);
    return r;
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_ProcessEnv_get(JNIEnv *env, jclass c, jstring name) {
    const char *n = (*env)->GetStringUTFChars(env, name, NULL);
    const char *v = getenv(n);
    (*env)->ReleaseStringUTFChars(env, name, n);
    return v ? (*env)->NewStringUTF(env, v) : NULL;
}

JNIEXPORT jobjectArray JNICALL Java_dev_motu_android_ProcessEnv_all(JNIEnv *env, jclass c) {
    int n = 0;
    while (environ[n]) n++;
    jobjectArray out = (*env)->NewObjectArray(env, n, (*env)->FindClass(env, "java/lang/String"), NULL);
    for (int i = 0; i < n; i++) {
        jstring s = (*env)->NewStringUTF(env, environ[i]);
        (*env)->SetObjectArrayElement(env, out, i, s);
        (*env)->DeleteLocalRef(env, s);
    }
    return out;
}
