// motu's answer to the Android libraries an app's native code links (liblog, libandroid, libjnigraphics): the NDK, on the
// renderer's JVM. Each family drives the renderer's own Android — the app's AssetManager, its SensorManager,
// android.util.Log, the Surface it was handed — through dev.motu.android.Ndk, never a second model of it.
// The looper and the input queue are native on Android too (libutils), and are native here.
#pragma once
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <jni.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>

// Every NDK function is exported under its own name AND as bionic_<name>: bionic_translation's linker looks
// the bionic_ name up FIRST, so an app's library reaches these and never another definition already in the
// JVM (Robolectric's native runtime carries some of Android's own, which print to stderr).
#define NDK_EXPORT(name) extern __typeof__(name) bionic_##name __attribute__((alias(#name), visibility("default")));

/** This thread's JNIEnv; a native thread (the app's render thread) is attached as a daemon, detached on exit. */
JNIEnv *motu_env(void);
/** dev.motu.android.Ndk as the sandbox loaded it (a native thread's FindClass would not see it). */
jclass motu_ndk(void);
/** A static method of Ndk, looked up once per call site. */
jmethodID motu_static(JNIEnv *env, const char *name, const char *sig);
/** Clears a pending Java exception, printing it: returns 1 when there was one. */
int motu_failed(JNIEnv *env);

/** The log, before the JVM side is attached (the linker logs while it loads) and as a fallback. */
int motu_log(int prio, const char *tag, const char *text);

// Families that register natives on Ndk when the bridge attaches.
void motu_sensor_attach(JNIEnv *env, jclass ndk);
void motu_choreographer_attach(JNIEnv *env, jclass ndk);
/** A tombstone when the process aborts, as debuggerd writes (tombstone.c). */
void motu_tombstone_attach(void);

// ALooper internals the sensor and input queues use.
typedef struct ALooper ALooper;
typedef int (*ALooper_callbackFunc)(int fd, int events, void *data);
ALooper *ALooper_forThread(void);
int ALooper_addFd(ALooper *looper, int fd, int ident, int events, ALooper_callbackFunc callback, void *data);
int ALooper_removeFd(ALooper *looper, int fd);
void ALooper_acquire(ALooper *looper);
void ALooper_release(ALooper *looper);
