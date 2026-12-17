// Android's own libstdc++.so: the bare minimum C++ runtime an app built against the platform's (not the NDK's
// libc++) links — operator new and delete, the guards of function-local statics, and __cxa_pure_virtual.
// Loaded as the host library the stand-in libstdc++.so is, never GLOBAL: these plain names reach only the app
// libraries that need libstdc++.so, after their own (an app's libc++_shared.so keeps its own new and delete).
#include <limits.h>
#include <linux/futex.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <unistd.h>

#define EXPORT __attribute__((visibility("default")))

// bionic's operator new aborts when out of memory: it has no exceptions to throw.
static void *allocate(size_t n) {
    void *p = malloc(n ? n : 1);
    if (!p) { fputs("libstdc++: operator new: out of memory\n", stderr); abort(); }
    return p;
}
EXPORT void *_Znwm(size_t n) { return allocate(n); }
EXPORT void *_Znam(size_t n) { return allocate(n); }
EXPORT void *_ZnwmRKSt9nothrow_t(size_t n, const void *nt) { (void)nt; return malloc(n ? n : 1); }
EXPORT void *_ZnamRKSt9nothrow_t(size_t n, const void *nt) { (void)nt; return malloc(n ? n : 1); }
EXPORT void _ZdlPv(void *p) { free(p); }
EXPORT void _ZdaPv(void *p) { free(p); }
EXPORT void _ZdlPvRKSt9nothrow_t(void *p, const void *nt) { (void)nt; free(p); }
EXPORT void _ZdaPvRKSt9nothrow_t(void *p, const void *nt) { (void)nt; free(p); }
EXPORT const char _ZSt7nothrow = 0;

EXPORT void __cxa_pure_virtual(void) {
    fputs("libstdc++: pure virtual function called\n", stderr);
    abort();
}

// The Itanium ABI's guard: a 64-bit word whose first byte is non-zero once the static is initialised. Its
// second 32-bit half is this runtime's state: 0 idle, 1 being initialised, 2 being initialised with waiters.
static long futex(_Atomic int *addr, int op, int val) { return syscall(SYS_futex, addr, op, val, NULL, NULL, 0); }
EXPORT int __cxa_guard_acquire(int64_t *guard) {
    if (__atomic_load_n((char *)guard, __ATOMIC_ACQUIRE)) return 0;
    _Atomic int *state = (_Atomic int *)((char *)guard + 4);
    for (;;) {
        int s = 0;
        if (atomic_compare_exchange_strong(state, &s, 1)) {
            if (__atomic_load_n((char *)guard, __ATOMIC_ACQUIRE)) { atomic_store(state, 0); return 0; }
            return 1; // this thread initialises it
        }
        if (s == 1 && !atomic_compare_exchange_strong(state, &s, 2) && s == 0) continue;
        futex(state, FUTEX_WAIT_PRIVATE, 2);
        if (__atomic_load_n((char *)guard, __ATOMIC_ACQUIRE)) return 0;
    }
}
static void release(int64_t *guard, int done) {
    if (done) __atomic_store_n((char *)guard, 1, __ATOMIC_RELEASE);
    _Atomic int *state = (_Atomic int *)((char *)guard + 4);
    if (atomic_exchange(state, 0) == 2) futex(state, FUTEX_WAKE_PRIVATE, INT_MAX);
}
EXPORT void __cxa_guard_release(int64_t *guard) { release(guard, 1); }
EXPORT void __cxa_guard_abort(int64_t *guard) { release(guard, 0); }
