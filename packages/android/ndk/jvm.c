// The NDK layer's way back into the renderer's JVM.
#include "ndk.h"

#include <pthread.h>
#include <stdio.h>

static JavaVM *vm;
static jclass ndk;           // dev.motu.android.Ndk (global ref)
static jclass logClass;      // android.util.Log (global ref)
static jmethodID logPrintln;
static pthread_key_t attached;

static void detach(void *unused) { (void)unused; if (vm) (*vm)->DetachCurrentThread(vm); }

/** Called by motu's bridge once, from a native method of a sandbox class: both classes are the sandbox's. */
__attribute__((visibility("default"))) void motu_ndk_attach(JNIEnv *env, jclass ndkClass, jclass log) {
    if (vm) return;
    pthread_key_create(&attached, detach);
    ndk = (*env)->NewGlobalRef(env, ndkClass);
    logClass = (*env)->NewGlobalRef(env, log);
    logPrintln = (*env)->GetStaticMethodID(env, logClass, "println", "(ILjava/lang/String;Ljava/lang/String;)I");
    motu_sensor_attach(env, ndk);
    motu_choreographer_attach(env, ndk);
    motu_tombstone_attach();
    (*env)->GetJavaVM(env, &vm); // last: motu_env() answers only once everything above is in place
}

JNIEnv *motu_env(void) {
    if (!vm) return NULL;
    JNIEnv *env;
    if ((*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6) == JNI_OK) return env;
    JavaVMAttachArgs args = { JNI_VERSION_1_6, "motu-native", NULL };
    if ((*vm)->AttachCurrentThreadAsDaemon(vm, (void **)&env, &args) != JNI_OK) return NULL;
    pthread_setspecific(attached, (void *)1); // a thread the app started: detach it when it ends
    return env;
}

jclass motu_ndk(void) { return ndk; }

jmethodID motu_static(JNIEnv *env, const char *name, const char *sig) {
    jmethodID m = (*env)->GetStaticMethodID(env, ndk, name, sig);
    if (!m) { motu_failed(env); fprintf(stderr, "motu ndk: no Ndk.%s%s\n", name, sig); }
    return m;
}

int motu_failed(JNIEnv *env) {
    if (!(*env)->ExceptionCheck(env)) return 0;
    (*env)->ExceptionDescribe(env);
    (*env)->ExceptionClear(env);
    return 1;
}

// android.util.Log.println: where the app's Java log goes, so one log holds both, as logd does on a device.
int motu_log_java(int prio, const char *tag, const char *text) {
    JNIEnv *env = motu_env();
    if (!env || !logPrintln) return 0;
    if (prio < 2) prio = 2; else if (prio > 7) prio = 7; // VERBOSE..ASSERT: Log refuses anything else
    jstring t = (*env)->NewStringUTF(env, tag ? tag : "");
    jstring m = (*env)->NewStringUTF(env, text ? text : "");
    if (t && m) (*env)->CallStaticIntMethod(env, logClass, logPrintln, prio, t, m);
    int failed = motu_failed(env);
    if (t) (*env)->DeleteLocalRef(env, t);
    if (m) (*env)->DeleteLocalRef(env, m);
    return !failed && t && m;
}
