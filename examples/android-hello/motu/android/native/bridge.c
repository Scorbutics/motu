// motu's bridge from the renderer's JVM to an app's Android native libraries.
//
// The app's .so files are linked against Android's C library (bionic), so the desktop's loader cannot load
// them. bionic_translation's linker (libdl_bio) can: it maps libc.so & co to glibc-backed libraries, and the
// Android libraries an app links (liblog, libandroid) to motu's NDK layer (libmotu_android.so). This bridge
// loads that linker, opens the app's libraries through it, runs their JNI_OnLoad with this JVM, and binds
// their Java_* functions with RegisterNatives (the JVM cannot see libraries it did not load itself).
// Its Java side is dev.motu.android.NativeLibs, which System.loadLibrary reaches through motu's runner.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <jni.h>
#include <link.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void *(*b_dlopen)(const char *, int);
static void *(*b_dlsym)(void *, const char *);
static const char *(*b_dlerror)(void);

static jstring str(JNIEnv *env, const char *s) { return (*env)->NewStringUTF(env, s ? s : ""); }

#define UTF(js, c) const char *c = (*env)->GetStringUTFChars(env, js, 0)
#define UNUTF(js, c) (*env)->ReleaseStringUTFChars(env, js, c)

// init(linker, dataDirs, libPath, ndkLib, ndkClass, logClass): null, or why the linker could not start.
// The linker reads its environment when it loads, so that is set first; the NDK layer is loaded GLOBAL
// before it, so its `bionic_` names are found by the linker's first lookup.
JNIEXPORT jstring JNICALL Java_dev_motu_android_NativeLibs_init(JNIEnv *env, jclass c, jstring linker, jstring dataDirs,
                                                               jstring libPath, jstring ndkLib, jclass ndkClass, jclass logClass) {
    (void)c;
    if (b_dlopen) return NULL;
    UTF(linker, l); UTF(dataDirs, d); UTF(libPath, p); UTF(ndkLib, n);
    jstring err = NULL;
    setenv("XDG_DATA_DIRS", d, 1);
    setenv("BIONIC_LD_LIBRARY_PATH", p, 1);
    setenv("LINKER_DIE_AT_RUNTIME", "1", 1); // a function nobody answers stops the app loudly when CALLED
    void *ndk = dlopen(n, RTLD_NOW | RTLD_GLOBAL);
    void (*attach)(JNIEnv *, jclass, jclass) = ndk ? (void (*)(JNIEnv *, jclass, jclass))dlsym(ndk, "motu_ndk_attach") : NULL;
    if (!attach) err = str(env, ndk ? "motu_ndk_attach is missing" : dlerror());
    else {
        attach(env, ndkClass, logClass);
        void *h = dlopen(l, RTLD_NOW | RTLD_GLOBAL);
        if (!h) err = str(env, dlerror());
        else {
            b_dlopen = dlsym(h, "bionic_dlopen");
            b_dlsym = dlsym(h, "bionic_dlsym");
            b_dlerror = dlsym(h, "bionic_dlerror");
            // What bionic_translation's main_executable/bionic_compat.c does from an executable: on glibc,
            // the linker's debugger list is glibc's own.
            struct r_debug **r = dlsym(h, "_r_debug_ptr");
            if (r) *r = &_r_debug;
            int *verbosity = dlsym(h, "apkenv_debug_verbosity");
            if (verbosity) *verbosity = getenv("MOTU_LOG_LINKER") ? 3 : 0;
            if (!b_dlopen || !b_dlsym || !b_dlerror) { err = str(env, "not bionic_translation's linker"); b_dlopen = NULL; }
        }
    }
    UNUTF(linker, l); UNUTF(dataDirs, d); UNUTF(libPath, p); UNUTF(ndkLib, n);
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
