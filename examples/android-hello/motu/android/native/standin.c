// The stand-in for one of the app's native libraries, on the renderer's java.library.path under that library's
// own name (lib<name>.so, a copy of this file). The app's System.loadLibrary(name) is the JVM's own: it finds
// this, loads it, and calls its JNI_OnLoad — in the context of the class that called loadLibrary, so FindClass
// here sees the app's classes, as JNI_OnLoad does on a device. It hands over to dev.motu.android.NativeLibs,
// which loads the REAL library (bionic's) through bionic_translation's linker and binds its natives. A failure
// there is the UnsatisfiedLinkError the app's loadLibrary throws.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <jni.h>
#include <string.h>

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *vm, void *reserved) {
    (void)reserved;
    JNIEnv *env;
    if ((*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6) != JNI_OK) return JNI_ERR;
    Dl_info self;
    if (!dladdr((void *)JNI_OnLoad, &self) || !self.dli_fname) return JNI_ERR;
    const char *file = strrchr(self.dli_fname, '/');
    file = file ? file + 1 : self.dli_fname;
    jclass nativeLibs = (*env)->FindClass(env, "dev/motu/android/NativeLibs");
    if (!nativeLibs) return JNI_ERR; // the NoClassDefFoundError stays pending: the app's loadLibrary throws it
    jmethodID load = (*env)->GetStaticMethodID(env, nativeLibs, "load", "(Ljava/lang/String;)V");
    if (!load) return JNI_ERR;
    jstring name = (*env)->NewStringUTF(env, file);
    (*env)->CallStaticVoidMethod(env, nativeLibs, load, name);
    (*env)->DeleteLocalRef(env, name);
    return (*env)->ExceptionCheck(env) ? JNI_ERR : JNI_VERSION_1_6;
}
