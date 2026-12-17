// bionic's threads, on glibc's. On x86-64 the two agree on the size of every pthread object an app holds
// (mutex 40 bytes, cond 48, rwlock 56, attr 56, barrier 32; the attrs and spinlock are larger in bionic), and on
// what all-zero memory means: a default mutex, cond, rwlock, once. So glibc runs on the app's own objects, in
// place, and only what bionic does differently is answered here:
//  - its static initializers for a recursive or an error-checking mutex, which glibc would read as locked;
//  - sem_t, which is 16 bytes in bionic and 32 in glibc: a semaphore on a futex, in the app's 16 bytes;
//  - the functions bionic has and glibc does not (the _monotonic_np waits, pthread_cleanup's push and pop,
//    pthread_atfork, which glibc only has in its static library).
#define _GNU_SOURCE
#include <errno.h>
#include <limits.h>
#include <linux/futex.h>
#include <pthread.h>
#include <semaphore.h>
#include <stdatomic.h>
#include <stdint.h>
#include <string.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

#define BIONIC __attribute__((visibility("default")))

// ---- mutex: bionic's PTHREAD_RECURSIVE_MUTEX_INITIALIZER and PTHREAD_ERRORCHECK_MUTEX_INITIALIZER ----------
// bionic writes the type into its state word (bits 14-15) and nothing else. glibc keeps its lock word first
// and the type at byte 16: it would see a normal mutex, held. A normal glibc mutex's lock word is only ever 0,
// 1 or 2 (a thread id only for a robust or PI one, whose type is never 0), so a type of 0 with 0x4000 or 0x8000
// in the lock word is unambiguously bionic's initializer. It is rewritten in place, once, on first use.
enum { BIONIC_RECURSIVE_INIT = 0x4000, BIONIC_ERRORCHECK_INIT = 0x8000 };

static inline int bionicInitializer(pthread_mutex_t *m) {
    int word = __atomic_load_n((int *)m, __ATOMIC_ACQUIRE);
    return (word == BIONIC_RECURSIVE_INIT || word == BIONIC_ERRORCHECK_INIT) && m->__data.__kind == 0;
}

static pthread_mutex_t *fixed(pthread_mutex_t *m) {
    if (__builtin_expect(!m || !bionicInitializer(m), 1)) return m;
    static pthread_mutex_t rewriting = PTHREAD_MUTEX_INITIALIZER;
    pthread_mutex_lock(&rewriting);
    if (bionicInitializer(m)) {
        int word = *(int *)m;
        pthread_mutexattr_t a;
        pthread_mutexattr_init(&a);
        pthread_mutexattr_settype(&a, word == BIONIC_RECURSIVE_INIT ? PTHREAD_MUTEX_RECURSIVE : PTHREAD_MUTEX_ERRORCHECK);
        pthread_mutex_t fresh;
        pthread_mutex_init(&fresh, &a);
        pthread_mutexattr_destroy(&a);
        // Everything but the lock word first; the lock word last, released: a thread that then sees it as
        // glibc's sees the type too.
        memcpy((char *)m + sizeof(int), (char *)&fresh + sizeof(int), sizeof fresh - sizeof(int));
        __atomic_store_n((int *)m, *(int *)&fresh, __ATOMIC_RELEASE);
    }
    pthread_mutex_unlock(&rewriting);
    return m;
}

pthread_mutex_t *motu_mutex(pthread_mutex_t *m) { return fixed(m); }

BIONIC int bionic_pthread_mutex_lock(pthread_mutex_t *m) { return pthread_mutex_lock(fixed(m)); }
BIONIC int bionic_pthread_mutex_trylock(pthread_mutex_t *m) { return pthread_mutex_trylock(fixed(m)); }
BIONIC int bionic_pthread_mutex_unlock(pthread_mutex_t *m) { return pthread_mutex_unlock(fixed(m)); }
BIONIC int bionic_pthread_mutex_destroy(pthread_mutex_t *m) { return pthread_mutex_destroy(fixed(m)); }
BIONIC int bionic_pthread_mutex_consistent(pthread_mutex_t *m) { return pthread_mutex_consistent(fixed(m)); }
BIONIC int bionic_pthread_cond_wait(pthread_cond_t *c, pthread_mutex_t *m) { return pthread_cond_wait(c, fixed(m)); }
BIONIC int bionic_pthread_cond_timedwait(pthread_cond_t *c, pthread_mutex_t *m, const struct timespec *t) {
    return pthread_cond_timedwait(c, fixed(m), t);
}
BIONIC int bionic_pthread_cond_clockwait(pthread_cond_t *c, pthread_mutex_t *m, clockid_t clock, const struct timespec *t) {
    return pthread_cond_clockwait(c, fixed(m), clock, t);
}
BIONIC int bionic_pthread_cond_timedwait_monotonic_np(pthread_cond_t *c, pthread_mutex_t *m, const struct timespec *t) {
    return pthread_cond_clockwait(c, fixed(m), CLOCK_MONOTONIC, t);
}
BIONIC int bionic_pthread_cond_timedwait_monotonic(pthread_cond_t *c, pthread_mutex_t *m, const struct timespec *t) {
    return pthread_cond_clockwait(c, fixed(m), CLOCK_MONOTONIC, t);
}
BIONIC int bionic_pthread_cond_timedwait_relative_np(pthread_cond_t *c, pthread_mutex_t *m, const struct timespec *rel) {
    if (!rel) return pthread_cond_wait(c, fixed(m));
    struct timespec at;
    clock_gettime(CLOCK_MONOTONIC, &at);
    at.tv_sec += rel->tv_sec;
    at.tv_nsec += rel->tv_nsec;
    if (at.tv_nsec >= 1000000000L) { at.tv_sec++; at.tv_nsec -= 1000000000L; }
    return pthread_cond_clockwait(c, fixed(m), CLOCK_MONOTONIC, &at);
}

// ---- sem_t: 16 bytes in bionic, 32 in glibc. A counting semaphore on a futex, in the app's own 16 bytes ------
typedef struct {
    _Atomic unsigned value;
    _Atomic unsigned waiters;
    int shared;
    int reserved;
} bsem;
_Static_assert(sizeof(bsem) == 16, "bionic's sem_t is 16 bytes on LP64");

static long futex(void *addr, int op, unsigned val, const struct timespec *t, unsigned mask) {
    return syscall(SYS_futex, addr, op, val, t, NULL, mask);
}

BIONIC int bionic_sem_init(bsem *s, int shared, unsigned value) {
    if (value > SEM_VALUE_MAX) { errno = EINVAL; return -1; }
    atomic_store(&s->value, value);
    atomic_store(&s->waiters, 0);
    s->shared = shared != 0;
    s->reserved = 0;
    return 0;
}
BIONIC int bionic_sem_destroy(bsem *s) { (void)s; return 0; }

BIONIC int bionic_sem_post(bsem *s) {
    unsigned v = atomic_load(&s->value);
    do {
        if (v >= SEM_VALUE_MAX) { errno = EOVERFLOW; return -1; }
    } while (!atomic_compare_exchange_weak(&s->value, &v, v + 1));
    if (atomic_load(&s->waiters)) futex(&s->value, s->shared ? FUTEX_WAKE : FUTEX_WAKE_PRIVATE, 1, NULL, 0);
    return 0;
}

static int take(bsem *s) {
    unsigned v = atomic_load(&s->value);
    while (v > 0)
        if (atomic_compare_exchange_weak(&s->value, &v, v - 1)) return 1;
    return 0;
}

BIONIC int bionic_sem_trywait(bsem *s) {
    if (take(s)) return 0;
    errno = EAGAIN;
    return -1;
}

// Waits until the value can be taken, or the absolute time `at` on `clock` (none: forever). bionic retries a
// wait a signal interrupted, as it does for apps targeting API 24 and up.
static int waitOn(bsem *s, clockid_t clock, const struct timespec *at) {
    if (at && (at->tv_nsec < 0 || at->tv_nsec >= 1000000000L)) { errno = EINVAL; return -1; }
    int op = FUTEX_WAIT_BITSET | (s->shared ? 0 : FUTEX_PRIVATE_FLAG) | (clock == CLOCK_REALTIME ? FUTEX_CLOCK_REALTIME : 0);
    for (;;) {
        if (take(s)) return 0;
        atomic_fetch_add(&s->waiters, 1);
        long r = futex(&s->value, op, 0, at, FUTEX_BITSET_MATCH_ANY);
        int e = errno;
        atomic_fetch_sub(&s->waiters, 1);
        if (r == -1 && e == ETIMEDOUT) {
            if (take(s)) return 0;
            errno = ETIMEDOUT;
            return -1;
        }
    }
}
BIONIC int bionic_sem_wait(bsem *s) { return waitOn(s, CLOCK_MONOTONIC, NULL); }
BIONIC int bionic_sem_timedwait(bsem *s, const struct timespec *at) { return waitOn(s, CLOCK_REALTIME, at); }
BIONIC int bionic_sem_clockwait(bsem *s, clockid_t clock, const struct timespec *at) {
    if (clock != CLOCK_REALTIME && clock != CLOCK_MONOTONIC) { errno = EINVAL; return -1; }
    return waitOn(s, clock, at);
}
BIONIC int bionic_sem_timedwait_monotonic_np(bsem *s, const struct timespec *at) { return waitOn(s, CLOCK_MONOTONIC, at); }
BIONIC int bionic_sem_getvalue(bsem *s, int *value) { *value = (int)atomic_load(&s->value); return 0; }
// bionic has no named semaphores.
BIONIC sem_t *bionic_sem_open(const char *name, int flags, ...) { (void)name; (void)flags; errno = ENOSYS; return SEM_FAILED; }
BIONIC int bionic_sem_close(sem_t *s) { (void)s; errno = EINVAL; return -1; }
BIONIC int bionic_sem_unlink(const char *name) { (void)name; errno = ENOENT; return -1; }

// ---- pthread_cleanup_push/pop: bionic's macros call these with a record on the caller's stack ----------------
typedef struct bcleanup {
    struct bcleanup *prev;
    void (*routine)(void *);
    void *arg;
} bcleanup;
static __thread bcleanup *cleanups;

BIONIC void bionic___pthread_cleanup_push(bcleanup *c, void (*routine)(void *), void *arg) {
    c->prev = cleanups;
    c->routine = routine;
    c->arg = arg;
    cleanups = c;
}
BIONIC void bionic___pthread_cleanup_pop(bcleanup *c, int execute) {
    cleanups = c->prev;
    if (execute) c->routine(c->arg);
}
// bionic's pthread_exit runs the pushed handlers, innermost first, then exits the thread.
BIONIC void bionic_pthread_exit(void *value) {
    while (cleanups) {
        bcleanup *c = cleanups;
        cleanups = c->prev;
        c->routine(c->arg);
    }
    pthread_exit(value);
}

// glibc's pthread_atfork is in its static libc_nonshared.a: the shared library has __register_atfork.
extern int __register_atfork(void (*prepare)(void), void (*parent)(void), void (*child)(void), void *dso);
BIONIC int bionic_pthread_atfork(void (*prepare)(void), void (*parent)(void), void (*child)(void)) {
    return __register_atfork(prepare, parent, child, NULL);
}
