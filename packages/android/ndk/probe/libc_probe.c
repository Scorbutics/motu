// What an app's code asks of bionic's libc where bionic and glibc differ, held against what the loader and the
// NDK layer answer (libc_pthread.c, libc_math.c, libc_stdio.c, libc_misc.c, loader/loader.cpp). Each answer is
// one the app would see on a device; NdkProbeTest compares the line with it.
#include <dlfcn.h>
#include <errno.h>
#include <jni.h>
#include <locale.h>
#include <math.h>
#include <pthread.h>
#include <semaphore.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

// stdin, stdout and stderr as an app built for API 21 or 22 names them (the header no longer declares it).
extern unsigned char __sF[];

static pthread_mutex_t recursive = PTHREAD_RECURSIVE_MUTEX_INITIALIZER_NP;
static pthread_mutex_t errorcheck = PTHREAD_ERRORCHECK_MUTEX_INITIALIZER_NP;
static _Thread_local int perThread = 7;

static void *tryRecursive(void *arg) { (void)arg; return (void *)(long)pthread_mutex_trylock(&recursive); }
static void *postLater(void *s) { usleep(20000); sem_post((sem_t *)s); return NULL; }
static void *ownThreadLocal(void *arg) { (void)arg; perThread += 100; return (void *)(long)perThread; }
static int cleaned;
static void cleanup(void *arg) { cleaned += *(int *)arg; }
static void *cleanupThenExit(void *arg) {
    (void)arg;
    int one = 1;
    pthread_cleanup_push(cleanup, &one);
    pthread_exit(NULL); // runs the pushed handler, as bionic's pthread_exit does
    pthread_cleanup_pop(0);
    return NULL;
}
static void nothing(void) {}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_libc(JNIEnv *env, jclass c) {
    (void)c;
    char out[900];
    // Static initializers: bionic's recursive and error-checking mutexes, never initialised by a call.
    int r1 = pthread_mutex_lock(&recursive), r2 = pthread_mutex_lock(&recursive);
    pthread_t t;
    void *other;
    pthread_create(&t, NULL, tryRecursive, NULL);
    pthread_join(t, &other);
    int fromOther = (int)(long)other; // held by this thread: another one is refused (EBUSY)
    pthread_mutex_unlock(&recursive);
    int r3 = pthread_mutex_unlock(&recursive);
    int e1 = pthread_mutex_lock(&errorcheck), e2 = pthread_mutex_lock(&errorcheck);
    pthread_mutex_unlock(&errorcheck);

    // sem_t: bionic's is 16 bytes. A canary right after it must survive every call.
    struct { sem_t s; unsigned canary; } held = { .canary = 0xC0FFEE };
    sem_init(&held.s, 0, 0);
    pthread_create(&t, NULL, postLater, &held.s);
    int waited = sem_wait(&held.s);
    pthread_join(t, NULL);
    struct timespec past = { 1, 0 };
    int timed = sem_timedwait(&held.s, &past), timedErrno = errno;
    int tried = sem_trywait(&held.s), triedErrno = errno;
    sem_destroy(&held.s);

    // ELF TLS: every thread its own copy, initialised from the library's image.
    perThread++;
    pthread_create(&t, NULL, ownThreadLocal, NULL);
    pthread_join(t, &other);
    int otherCopy = (int)(long)other;

    // long double is IEEE binary128 in bionic: sqrt(2)² is 2 to ~1e-33 (x87's 80 bits would give ~1e-19).
    volatile long double two = 2.0L;
    long double root = sqrtl(two);
    int quad = fabsl(root * root - 2.0L) < 1e-30L;
    char *end;
    int parsed = strtold("1.5", &end) == 1.5L && *end == 0;

    // Locales: "" is C.UTF-8 on a device, whatever the host's is; the decimal point stays a point.
    const char *locale = setlocale(LC_ALL, "");
    char number[16];
    snprintf(number, sizeof number, "%.1f", 1.5);

    // dlopen of an Android library, then dlsym of a name bionic answers in its own shape.
    void *libm = dlopen("libm.so", RTLD_NOW);
    long double (*sinlOf)(long double) = libm ? (long double (*)(long double))dlsym(libm, "sinl") : NULL;

    cleaned = 0;
    pthread_create(&t, NULL, cleanupThenExit, NULL);
    pthread_join(t, NULL);

    snprintf(out, sizeof out,
             "recursive=%d,%d,%d,%d errorcheck=%d,%d sem=%d,%d:%d,%d:%d,canary=%d tls=%d,%d quad=%d strtold=%d "
             "locale=%s,%s sysconf=%ld,%d,%ld sF=%d,%d dlsym=%.5f cleanup=%d atfork=%d",
             r1, r2, fromOther, r3, e1, e2,
             waited, timed, timedErrno, tried, triedErrno, held.canary == 0xC0FFEE,
             perThread, otherCopy, quad, parsed,
             locale ? locale : "(null)", number,
             sysconf(_SC_PAGESIZE), sysconf(_SC_NPROCESSORS_ONLN) > 0, sysconf(_SC_NSIG),
             fileno((FILE *)(__sF + 152)), fileno((FILE *)(__sF + 2 * 152)),
             sinlOf ? (double)sinlOf(0.5L) : -1.0, cleaned, pthread_atfork(nothing, nothing, nothing));
    return (*env)->NewStringUTF(env, out);
}
