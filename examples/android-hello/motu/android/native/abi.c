// Where bionic's x86_64 ABI and glibc's part, and bionic_translation passes the call through as if they did
// not: found by compiling every type, field offset and constant bionic's headers declare with the NDK and with
// the host, and comparing (types, offsets and constants that match need nothing). Each function here takes the
// app's bionic layout or value and answers with glibc's; only the bionic_ names are exported, which
// bionic_translation's linker looks up first. This file is signals, pthread objects, stdio and the small rest;
// abi_posix.c is regex, glob, termios, posix_spawn and name lookup.
//
// What matched and needs nothing: setjmp/longjmp (glibc saves 8 bytes of mask, inside bionic's 88-byte
// jmp_buf), sem_t (glibc's sem_init writes 16 bytes, bionic's size), barriers, spinlocks (glibc's is smaller).
#define _GNU_SOURCE
#include "ndk.h"

#include <dlfcn.h>
#include <errno.h>
#include <fnmatch.h>
#include <langinfo.h>
#include <locale.h>
#include <malloc.h>
#include <math.h>
#include <poll.h>
#include <pthread.h>
#include <semaphore.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdio_ext.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/mman.h>
#include <sys/select.h>
#include <sys/signalfd.h>
#include <time.h>
#include <unistd.h>
#include <wchar.h>

#define BIONIC __attribute__((visibility("default")))

// ---- signal sets: bionic's sigset_t (and sigset64_t, on LP64) is the kernel's, 8 bytes; glibc's is 128 --------
// glibc's sigemptyset and sigfillset clear or fill all 128, which is 120 bytes of the caller's stack.

typedef unsigned long bset; // bionic sigset_t / sigset64_t

static void toGlibc(const bset *in, sigset_t *out) {
    sigemptyset(out);
    if (in) memcpy(out, in, sizeof *in); // the kernel's 64 signals are the first 8 bytes of glibc's set too
}
static void toBionic(const sigset_t *in, bset *out) { if (out) memcpy(out, in, sizeof *out); }
static int bit(int sig) { return sig >= 1 && sig <= 64 ? sig - 1 : -1; }

BIONIC int bionic_sigemptyset(bset *set) { if (!set) { errno = EINVAL; return -1; } *set = 0; return 0; }
BIONIC int bionic_sigfillset(bset *set) { if (!set) { errno = EINVAL; return -1; } *set = ~0UL; return 0; }
BIONIC int bionic_sigdelset(bset *set, int sig) {
    int b = bit(sig);
    if (!set || b < 0) { errno = EINVAL; return -1; }
    *set &= ~(1UL << b);
    return 0;
}
static int addset(bset *set, int sig) {
    int b = bit(sig);
    if (!set || b < 0) { errno = EINVAL; return -1; }
    *set |= 1UL << b;
    return 0;
}
static int ismember(const bset *set, int sig) {
    int b = bit(sig);
    if (!set || b < 0) { errno = EINVAL; return -1; }
    return (int)((*set >> b) & 1);
}
BIONIC int bionic_sigemptyset64(bset *set) { return bionic_sigemptyset(set); }
BIONIC int bionic_sigfillset64(bset *set) { return bionic_sigfillset(set); }
BIONIC int bionic_sigdelset64(bset *set, int sig) { return bionic_sigdelset(set, sig); }
BIONIC int bionic_sigaddset64(bset *set, int sig) { return addset(set, sig); }
BIONIC int bionic_sigismember64(const bset *set, int sig) { return ismember(set, sig); }

BIONIC int bionic_sigprocmask(int how, const bset *set, bset *old) {
    sigset_t s, o;
    toGlibc(set, &s);
    int r = sigprocmask(how, set ? &s : NULL, &o);
    if (r == 0) toBionic(&o, old);
    return r;
}
BIONIC int bionic_pthread_sigmask(int how, const bset *set, bset *old) {
    sigset_t s, o;
    toGlibc(set, &s);
    int r = pthread_sigmask(how, set ? &s : NULL, &o);
    if (r == 0) toBionic(&o, old);
    return r;
}
BIONIC int bionic_sigprocmask64(int how, const bset *set, bset *old) { return bionic_sigprocmask(how, set, old); }
BIONIC int bionic_pthread_sigmask64(int how, const bset *set, bset *old) { return bionic_pthread_sigmask(how, set, old); }
BIONIC int bionic_sigsuspend(const bset *set) { sigset_t s; toGlibc(set, &s); return sigsuspend(&s); }
BIONIC int bionic_sigsuspend64(const bset *set) { return bionic_sigsuspend(set); }
BIONIC int bionic_sigpending(bset *set) { sigset_t s; int r = sigpending(&s); if (r == 0) toBionic(&s, set); return r; }
BIONIC int bionic_sigpending64(bset *set) { return bionic_sigpending(set); }
BIONIC int bionic_sigwait(const bset *set, int *sig) { sigset_t s; toGlibc(set, &s); return sigwait(&s, sig); }
BIONIC int bionic_sigwait64(const bset *set, int *sig) { return bionic_sigwait(set, sig); }
BIONIC int bionic_sigwaitinfo(const bset *set, siginfo_t *info) { sigset_t s; toGlibc(set, &s); return sigwaitinfo(&s, info); }
BIONIC int bionic_sigwaitinfo64(const bset *set, siginfo_t *info) { return bionic_sigwaitinfo(set, info); }
BIONIC int bionic_sigtimedwait(const bset *set, siginfo_t *info, const struct timespec *t) {
    sigset_t s; toGlibc(set, &s); return sigtimedwait(&s, info, t);
}
BIONIC int bionic_sigtimedwait64(const bset *set, siginfo_t *info, const struct timespec *t) { return bionic_sigtimedwait(set, info, t); }
BIONIC int bionic_signalfd(int fd, const bset *set, int flags) { sigset_t s; toGlibc(set, &s); return signalfd(fd, &s, flags); }
BIONIC int bionic_signalfd64(int fd, const bset *set, int flags) { return bionic_signalfd(fd, set, flags); }
BIONIC int bionic_ppoll(struct pollfd *fds, unsigned int n, const struct timespec *t, const bset *set) {
    sigset_t s; toGlibc(set, &s); return ppoll(fds, n, t, set ? &s : NULL);
}
BIONIC int bionic_ppoll64(struct pollfd *fds, unsigned int n, const struct timespec *t, const bset *set) { return bionic_ppoll(fds, n, t, set); }
BIONIC int bionic_pselect(int n, fd_set *r, fd_set *w, fd_set *e, const struct timespec *t, const bset *set) {
    sigset_t s; toGlibc(set, &s); return pselect(n, r, w, e, t, set ? &s : NULL);
}
BIONIC int bionic_pselect64(int n, fd_set *r, fd_set *w, fd_set *e, const struct timespec *t, const bset *set) { return bionic_pselect(n, r, w, e, t, set); }
BIONIC int bionic_epoll_pwait(int fd, struct epoll_event *ev, int max, int timeout, const bset *set) {
    sigset_t s; toGlibc(set, &s); return epoll_pwait(fd, ev, max, timeout, set ? &s : NULL);
}
BIONIC int bionic_epoll_pwait64(int fd, struct epoll_event *ev, int max, int timeout, const bset *set) { return bionic_epoll_pwait(fd, ev, max, timeout, set); }
BIONIC int bionic_epoll_pwait2(int fd, struct epoll_event *ev, int max, const struct timespec *t, const bset *set) {
    sigset_t s; toGlibc(set, &s); return epoll_pwait2(fd, ev, max, t, set ? &s : NULL);
}
BIONIC int bionic_epoll_pwait2_64(int fd, struct epoll_event *ev, int max, const struct timespec *t, const bset *set) { return bionic_epoll_pwait2(fd, ev, max, t, set); }
// nfds_t is an unsigned int in bionic and an unsigned long in glibc: the upper half of the register is not the app's.
BIONIC int bionic_poll(struct pollfd *fds, unsigned int n, int timeout) { return poll(fds, n, timeout); }

// struct sigaction (LP64): { sa_flags; handler; sa_mask (8 bytes); sa_restorer }. bionic_translation's own
// sigaction copies only signals 35 and up of sa_mask, so a handler that asked for SIGINT or SIGALRM blocked
// while it ran had none of them blocked: every signal is carried here. 33 is kept on SIGRTMIN, as it does.
struct bsigaction { unsigned int sa_flags; void (*handler)(int); bset sa_mask; void (*sa_restorer)(void); };

BIONIC int bionic_sigaction(int sig, const struct bsigaction *act, struct bsigaction *old) {
    if (sig == 33) sig = SIGRTMIN;
    struct sigaction g, o;
    memset(&g, 0, sizeof g);
    memset(&o, 0, sizeof o);
    if (act) {
        g.sa_handler = act->handler;
        g.sa_flags = (int)act->sa_flags;
        g.sa_restorer = act->sa_restorer;
        for (int s = 1; s <= 64; s++) if ((act->sa_mask >> (s - 1)) & 1) sigaddset(&g.sa_mask, s); // glibc refuses its own two
    }
    int r = sigaction(sig, act ? &g : NULL, old ? &o : NULL);
    if (r == 0 && old) {
        memset(old, 0, sizeof *old);
        old->handler = o.sa_handler;
        old->sa_flags = (unsigned int)o.sa_flags;
        old->sa_restorer = o.sa_restorer;
        for (int s = 1; s <= 64; s++) if (sigismember(&o.sa_mask, s) == 1) old->sa_mask |= 1UL << (s - 1);
    }
    return r;
}
BIONIC int bionic_sigaction64(int sig, const struct bsigaction *act, struct bsigaction *old) { return bionic_sigaction(sig, act, old); }

// ---- pthread objects bionic_translation maps: the app's object holds a pointer to a glibc one ---------------
// Its wrappers cover the common calls; the rest reached glibc with the app's object, so glibc read or wrote the
// pointer itself. Objects the app never initialised (a static initializer) are mapped the way it maps them.

typedef struct { pthread_attr_t *glibc; } battr;
typedef struct { pthread_mutexattr_t *glibc; } bmutexattr;
typedef struct { pthread_condattr_t *glibc; } bcondattr;
typedef struct { pthread_mutex_t *glibc; } bmutex;
typedef struct { pthread_rwlock_t *glibc; } brwlock;
typedef struct { sem_t *glibc; } bsem;

static int mapped(void *p, size_t size) {
    unsigned char v[2];
    uintptr_t page = (uintptr_t)p & ~(uintptr_t)4095;
    return p && size <= 4096 && mincore((void *)page, ((uintptr_t)p + size - page + 4095) & ~(uintptr_t)4095, v) == 0;
}
static void *shim(const char *name) { return dlsym(RTLD_DEFAULT, name); }

static pthread_mutex_t *mutexOf(bmutex *m) {
    if (!mapped(m->glibc, sizeof *m->glibc)) {
        // A statically initialised mutex: bionic_translation maps it on its first lock, by its initializer.
        static int (*trylock)(bmutex *), (*unlock)(bmutex *);
        if (!trylock) { trylock = shim("bionic_pthread_mutex_trylock"); unlock = shim("bionic_pthread_mutex_unlock"); }
        if (trylock && trylock(m) == 0) unlock(m);
    }
    return m->glibc;
}
static pthread_rwlock_t *rwlockOf(brwlock *rw) {
    if (!mapped(rw->glibc, sizeof *rw->glibc)) {
        static int (*init)(brwlock *, const void *);
        if (!init) init = shim("bionic_pthread_rwlock_init");
        if (init) init(rw, NULL); // what bionic_translation does with one never initialised: a default rwlock
    }
    return rw->glibc;
}
static sem_t *semOf(bsem *s) {
    if (!mapped(s->glibc, sizeof *s->glibc)) {
        static int (*init)(bsem *, int, unsigned);
        if (!init) init = shim("bionic_sem_init");
        if (init) init(s, 0, 0);
    }
    return s->glibc;
}

// PTHREAD_EXPLICIT_SCHED is 0 in bionic and 1 in glibc; PTHREAD_INHERIT_SCHED the other way round.
BIONIC int bionic_pthread_attr_setinheritsched(battr *a, int inherit) {
    if (inherit != 0 && inherit != 1) return EINVAL;
    return pthread_attr_setinheritsched(a->glibc, inherit == 0 ? PTHREAD_EXPLICIT_SCHED : PTHREAD_INHERIT_SCHED);
}
BIONIC int bionic_pthread_attr_getinheritsched(battr *a, int *inherit) {
    int g, r = pthread_attr_getinheritsched(a->glibc, &g);
    if (r == 0) *inherit = g == PTHREAD_EXPLICIT_SCHED ? 0 : 1;
    return r;
}
BIONIC int bionic_pthread_attr_setguardsize(battr *a, size_t s) { return pthread_attr_setguardsize(a->glibc, s); }
BIONIC int bionic_pthread_attr_getguardsize(battr *a, size_t *s) { return pthread_attr_getguardsize(a->glibc, s); }
BIONIC int bionic_pthread_attr_setscope(battr *a, int s) { return pthread_attr_setscope(a->glibc, s); }
BIONIC int bionic_pthread_attr_getscope(battr *a, int *s) { return pthread_attr_getscope(a->glibc, s); }
BIONIC int bionic_pthread_attr_setstack(battr *a, void *base, size_t size) { return pthread_attr_setstack(a->glibc, base, size); }

BIONIC int bionic_pthread_mutexattr_gettype(bmutexattr *a, int *t) { return pthread_mutexattr_gettype(a->glibc, t); }
BIONIC int bionic_pthread_mutexattr_setprotocol(bmutexattr *a, int p) { return pthread_mutexattr_setprotocol(a->glibc, p); }
BIONIC int bionic_pthread_mutexattr_getprotocol(bmutexattr *a, int *p) { return pthread_mutexattr_getprotocol(a->glibc, p); }
BIONIC int bionic_pthread_mutexattr_setpshared(bmutexattr *a, int p) { return pthread_mutexattr_setpshared(a->glibc, p); }
BIONIC int bionic_pthread_mutexattr_getpshared(bmutexattr *a, int *p) { return pthread_mutexattr_getpshared(a->glibc, p); }
BIONIC int bionic_pthread_condattr_getclock(bcondattr *a, clockid_t *c) { return pthread_condattr_getclock(a->glibc, c); }
BIONIC int bionic_pthread_condattr_setpshared(bcondattr *a, int p) { return pthread_condattr_setpshared(a->glibc, p); }
BIONIC int bionic_pthread_condattr_getpshared(bcondattr *a, int *p) { return pthread_condattr_getpshared(a->glibc, p); }

BIONIC int bionic_pthread_mutex_timedlock(bmutex *m, const struct timespec *t) { return pthread_mutex_timedlock(mutexOf(m), t); }
BIONIC int bionic_pthread_mutex_clocklock(bmutex *m, clockid_t c, const struct timespec *t) { return pthread_mutex_clocklock(mutexOf(m), c, t); }
BIONIC int bionic_pthread_mutex_timedlock_monotonic_np(bmutex *m, const struct timespec *t) { return pthread_mutex_clocklock(mutexOf(m), CLOCK_MONOTONIC, t); }

BIONIC int bionic_pthread_rwlock_tryrdlock(brwlock *rw) { return pthread_rwlock_tryrdlock(rwlockOf(rw)); }
BIONIC int bionic_pthread_rwlock_trywrlock(brwlock *rw) { return pthread_rwlock_trywrlock(rwlockOf(rw)); }
BIONIC int bionic_pthread_rwlock_timedrdlock(brwlock *rw, const struct timespec *t) { return pthread_rwlock_timedrdlock(rwlockOf(rw), t); }
BIONIC int bionic_pthread_rwlock_timedwrlock(brwlock *rw, const struct timespec *t) { return pthread_rwlock_timedwrlock(rwlockOf(rw), t); }
BIONIC int bionic_pthread_rwlock_clockrdlock(brwlock *rw, clockid_t c, const struct timespec *t) { return pthread_rwlock_clockrdlock(rwlockOf(rw), c, t); }
BIONIC int bionic_pthread_rwlock_clockwrlock(brwlock *rw, clockid_t c, const struct timespec *t) { return pthread_rwlock_clockwrlock(rwlockOf(rw), c, t); }
BIONIC int bionic_pthread_rwlock_timedrdlock_monotonic_np(brwlock *rw, const struct timespec *t) { return pthread_rwlock_clockrdlock(rwlockOf(rw), CLOCK_MONOTONIC, t); }
BIONIC int bionic_pthread_rwlock_timedwrlock_monotonic_np(brwlock *rw, const struct timespec *t) { return pthread_rwlock_clockwrlock(rwlockOf(rw), CLOCK_MONOTONIC, t); }
// bionic's rwlockattr is not mapped (both are 8 bytes), but its kinds are numbered differently: bionic has
// READER 0 and WRITER_NONRECURSIVE 1, glibc READER 0, WRITER 1, WRITER_NONRECURSIVE 2.
BIONIC int bionic_pthread_rwlockattr_setkind_np(pthread_rwlockattr_t *a, int kind) {
    if (kind != 0 && kind != 1) return EINVAL;
    return pthread_rwlockattr_setkind_np(a, kind ? PTHREAD_RWLOCK_PREFER_WRITER_NONRECURSIVE_NP : PTHREAD_RWLOCK_PREFER_READER_NP);
}
BIONIC int bionic_pthread_rwlockattr_getkind_np(const pthread_rwlockattr_t *a, int *kind) {
    int g, r = pthread_rwlockattr_getkind_np(a, &g);
    if (r == 0) *kind = g == PTHREAD_RWLOCK_PREFER_READER_NP ? 0 : 1;
    return r;
}

BIONIC int bionic_sem_getvalue(bsem *s, int *v) { return sem_getvalue(semOf(s), v); }
BIONIC int bionic_sem_clockwait(bsem *s, clockid_t c, const struct timespec *t) { return sem_clockwait(semOf(s), c, t); }
BIONIC int bionic_sem_timedwait_monotonic_np(bsem *s, const struct timespec *t) { return sem_clockwait(semOf(s), CLOCK_MONOTONIC, t); }

// ---- stdio, malloc, libgen ----------------------------------------------------------------------------------

// fpos_t is an off_t in bionic (8 bytes) and a struct in glibc (16): glibc's fgetpos wrote past it.
BIONIC int bionic_fgetpos(FILE *f, off_t *pos) { off_t o = ftello(f); if (o < 0) return -1; *pos = o; return 0; }
BIONIC int bionic_fsetpos(FILE *f, const off_t *pos) { return fseeko(f, *pos, SEEK_SET); }
BIONIC int bionic_fgetpos64(FILE *f, off_t *pos) { return bionic_fgetpos(f, pos); }
BIONIC int bionic_fsetpos64(FILE *f, const off_t *pos) { return bionic_fsetpos(f, pos); }
// BUFSIZ is 1024 in bionic and 8192 in glibc: setbuf's buffer is the app's BUFSIZ.
BIONIC void bionic_setbuf(FILE *f, char *buf) { setvbuf(f, buf, buf ? _IOFBF : _IONBF, 1024); }
BIONIC int bionic_fpurge(FILE *f) { __fpurge(f); return 0; }
BIONIC size_t bionic___freadahead(FILE *f) { return f->_IO_read_end - f->_IO_read_ptr; }
BIONIC void bionic___fseterr(FILE *f) { f->_flags |= 0x20; } // _IO_ERR_SEEN
// bionic's struct mallinfo has size_t fields: glibc's mallinfo2.
BIONIC struct mallinfo2 bionic_mallinfo(void) { return mallinfo2(); }

// libgen's basename and dirname as bionic has them (POSIX): the input is never written, the answer is the
// thread's own. glibc's exported basename is the GNU one ("/a/b/" is ""), and its dirname writes the input.
static __thread char baseBuf[4096], dirBuf[4096];
BIONIC char *bionic_basename(const char *path) {
    if (!path || !*path) return strcpy(baseBuf, ".");
    const char *end = path + strlen(path) - 1;
    while (end > path && *end == '/') end--;
    const char *start = end;
    while (start > path && start[-1] != '/') start--;
    size_t n = (size_t)(end - start + 1);
    if (n >= sizeof baseBuf) { errno = ENAMETOOLONG; return NULL; }
    memcpy(baseBuf, start, n);
    baseBuf[n] = 0;
    return baseBuf;
}
BIONIC char *bionic_dirname(const char *path) {
    if (!path || !*path) return strcpy(dirBuf, ".");
    const char *end = path + strlen(path) - 1;
    while (end > path && *end == '/') end--;
    while (end > path && *end != '/') end--;
    if (end == path) return strcpy(dirBuf, *end == '/' ? "/" : ".");
    while (end > path && end[-1] == '/') end--;
    if (end == path) return strcpy(dirBuf, "/"); // "//a"
    size_t n = (size_t)(end - path);
    if (n >= sizeof dirBuf) { errno = ENAMETOOLONG; return NULL; }
    memcpy(dirBuf, path, n);
    dirBuf[n] = 0;
    return dirBuf;
}
// What <string.h> names basename under _GNU_SOURCE in bionic: glibc's own.
BIONIC const char *bionic___gnu_basename(const char *path) { const char *s = strrchr(path, '/'); return s ? s + 1 : path; }

// ---- numbered differently ------------------------------------------------------------------------------------

// fnmatch: FNM_NOESCAPE and FNM_PATHNAME are 1 and 2 in bionic, 2 and 1 in glibc; the rest agree.
BIONIC int bionic_fnmatch(const char *pattern, const char *string, int flags) {
    int g = flags & ~3;
    if (flags & 1) g |= FNM_NOESCAPE;
    if (flags & 2) g |= FNM_PATHNAME;
    return fnmatch(pattern, string, g);
}

// pathconf: bionic numbers _PC_FILESIZEBITS..._PC_SYNC_IO 0...19.
static const int pathconfNames[] = {
    _PC_FILESIZEBITS, _PC_LINK_MAX, _PC_MAX_CANON, _PC_MAX_INPUT, _PC_NAME_MAX, _PC_PATH_MAX, _PC_PIPE_BUF,
    _PC_2_SYMLINKS, _PC_ALLOC_SIZE_MIN, _PC_REC_INCR_XFER_SIZE, _PC_REC_MAX_XFER_SIZE, _PC_REC_MIN_XFER_SIZE,
    _PC_REC_XFER_ALIGN, _PC_SYMLINK_MAX, _PC_CHOWN_RESTRICTED, _PC_NO_TRUNC, _PC_VDISABLE, _PC_ASYNC_IO,
    _PC_PRIO_IO, _PC_SYNC_IO,
};
static int pathconfName(int name) {
    return name >= 0 && name < (int)(sizeof pathconfNames / sizeof *pathconfNames) ? pathconfNames[name] : -1;
}
BIONIC long bionic_pathconf(const char *path, int name) {
    int g = pathconfName(name);
    if (g < 0) { errno = EINVAL; return -1; }
    return pathconf(path, g);
}
BIONIC long bionic_fpathconf(int fd, int name) {
    int g = pathconfName(name);
    if (g < 0) { errno = EINVAL; return -1; }
    return fpathconf(fd, g);
}

// nl_langinfo: bionic numbers its items 1...55 (CODESET first); glibc's encode a category and an index. And bionic
// answers as C.UTF-8 whatever the locale (it has no other), where glibc would follow the renderer host's.
static const nl_item langinfoItems[] = {
    0, CODESET, D_T_FMT, D_FMT, T_FMT, T_FMT_AMPM, AM_STR, PM_STR,
    DAY_1, DAY_2, DAY_3, DAY_4, DAY_5, DAY_6, DAY_7, ABDAY_1, ABDAY_2, ABDAY_3, ABDAY_4, ABDAY_5, ABDAY_6, ABDAY_7,
    MON_1, MON_2, MON_3, MON_4, MON_5, MON_6, MON_7, MON_8, MON_9, MON_10, MON_11, MON_12,
    ABMON_1, ABMON_2, ABMON_3, ABMON_4, ABMON_5, ABMON_6, ABMON_7, ABMON_8, ABMON_9, ABMON_10, ABMON_11, ABMON_12,
    ERA, ERA_D_FMT, ERA_D_T_FMT, ERA_T_FMT, ALT_DIGITS, RADIXCHAR, THOUSEP, YESEXPR, NOEXPR, CRNCYSTR,
};
BIONIC char *bionic_nl_langinfo(int item) {
    static locale_t bionics;
    if (!bionics) bionics = newlocale(LC_ALL_MASK, "C.UTF-8", (locale_t)0);
    if (item <= 0 || item >= (int)(sizeof langinfoItems / sizeof *langinfoItems)) return (char *)"";
    return bionics ? nl_langinfo_l(langinfoItems[item], bionics) : nl_langinfo(langinfoItems[item]);
}
BIONIC char *bionic_nl_langinfo_l(int item, locale_t l) { (void)l; return bionic_nl_langinfo(item); }

// ---- system properties: the app's own -------------------------------------------------------------------------
// bionic_translation answers "21" for ro.build.version.sdk and "" for everything else. The app's Java side reads
// android.os.SystemProperties (Robolectric's, from the SDK's build.prop): the native side now reads the same.

#define PROP_VALUE_MAX 92
typedef struct prop { struct prop *next; char name[]; } prop;
static prop *props;
static pthread_mutex_t propsLock = PTHREAD_MUTEX_INITIALIZER;

static int propertyOf(const char *name, char *value) {
    value[0] = 0;
    JNIEnv *env = motu_env();
    if (!env || !name) return 0;
    static jmethodID get;
    if (!get) get = motu_static(env, "systemProperty", "(Ljava/lang/String;)Ljava/lang/String;");
    if (!get) return 0;
    jstring n = (*env)->NewStringUTF(env, name);
    jstring v = n ? (*env)->CallStaticObjectMethod(env, motu_ndk(), get, n) : NULL;
    if (motu_failed(env)) v = NULL;
    if (v) {
        const char *s = (*env)->GetStringUTFChars(env, v, NULL);
        if (s) { snprintf(value, PROP_VALUE_MAX, "%s", s); (*env)->ReleaseStringUTFChars(env, v, s); }
        (*env)->DeleteLocalRef(env, v);
    }
    if (n) (*env)->DeleteLocalRef(env, n);
    return (int)strlen(value);
}

BIONIC int bionic___system_property_get(const char *name, char *value) { return propertyOf(name, value); }
BIONIC const prop *bionic___system_property_find(const char *name) {
    char v[PROP_VALUE_MAX];
    if (!propertyOf(name, v)) return NULL; // bionic: a property that is not set is not found
    pthread_mutex_lock(&propsLock);
    prop *p = props;
    while (p && strcmp(p->name, name)) p = p->next;
    if (!p && (p = malloc(sizeof *p + strlen(name) + 1))) { strcpy(p->name, name); p->next = props; props = p; }
    pthread_mutex_unlock(&propsLock);
    return p;
}
BIONIC int bionic___system_property_read(const prop *p, char *name, char *value) {
    char v[PROP_VALUE_MAX];
    if (name) snprintf(name, 32, "%s", p->name);
    int n = propertyOf(p->name, v);
    if (value) memcpy(value, v, (size_t)n + 1);
    return n;
}
BIONIC void bionic___system_property_read_callback(const prop *p, void (*cb)(void *, const char *, const char *, uint32_t), void *cookie) {
    char v[PROP_VALUE_MAX];
    propertyOf(p->name, v);
    cb(cookie, p->name, v, 0);
}
BIONIC int bionic_android_get_device_api_level(void) {
    char v[PROP_VALUE_MAX];
    return propertyOf("ro.build.version.sdk", v) ? atoi(v) : -1;
}

// ---- the rest bionic has and glibc does not ---------------------------------------------------------------

BIONIC int bionic_isfinite(double d) { return isfinite(d); }
BIONIC int bionic_isfinitef(float f) { return isfinite(f); }
BIONIC int bionic_isfinitel(long double d) { return isfinite(d); }
BIONIC int bionic___isfinitel(long double d) { return isfinite(d); }
BIONIC int bionic_isnormal(double d) { return isnormal(d); }
BIONIC int bionic_isnormalf(float f) { return isnormal(f); }
BIONIC int bionic_isnormall(long double d) { return isnormal(d); }
BIONIC int bionic___isnormal(double d) { return isnormal(d); }
BIONIC int bionic___isnormalf(float f) { return isnormal(f); }
BIONIC int bionic___isnormall(long double d) { return isnormal(d); }

BIONIC const char *bionic_getprogname(void) { return program_invocation_short_name; }
BIONIC void bionic_setprogname(const char *name) {
    const char *s = strrchr(name, '/');
    program_invocation_short_name = (char *)(s ? s + 1 : name);
}

extern int __cxa_at_quick_exit(void (*)(void *), void *);
BIONIC int bionic_at_quick_exit(void (*fn)(void)) { return __cxa_at_quick_exit((void (*)(void *))fn, NULL); }

BIONIC void *bionic___memrchr_chk(const void *s, int c, size_t n, size_t size) {
    if (n > size) { motu_log(7, "libc", "memrchr: prevented read past the end of the buffer"); abort(); }
    return memrchr(s, c, n);
}

BIONIC size_t bionic_wcsrtombs_l(char *d, const wchar_t **s, size_t n, mbstate_t *ps, locale_t l) { (void)l; return wcsrtombs(d, s, n, ps); }
BIONIC size_t bionic_mbsrtowcs_l(wchar_t *d, const char **s, size_t n, mbstate_t *ps, locale_t l) { (void)l; return mbsrtowcs(d, s, n, ps); }

// fdsan, as on a device where it is disabled: tags are kept by nobody, closes close.
static int fdsanLevel;
BIONIC uint64_t bionic_android_fdsan_create_owner_tag(int type, uint64_t value) { return ((uint64_t)(type & 0xff) << 56) | (value & ((1ULL << 56) - 1)); }
BIONIC void bionic_android_fdsan_exchange_owner_tag(int fd, uint64_t expected, uint64_t tag) { (void)fd; (void)expected; (void)tag; }
BIONIC int bionic_android_fdsan_close_with_tag(int fd, uint64_t tag) { (void)tag; return close(fd); }
BIONIC uint64_t bionic_android_fdsan_get_owner_tag(int fd) { (void)fd; return 0; }
BIONIC const char *bionic_android_fdsan_get_tag_type(uint64_t tag) { return tag ? "native object of unknown type" : "unowned"; }
BIONIC uint64_t bionic_android_fdsan_get_tag_value(uint64_t tag) { return tag & ((1ULL << 56) - 1); }
BIONIC int bionic_android_fdsan_get_error_level(void) { return fdsanLevel; }
BIONIC int bionic_android_fdsan_set_error_level(int level) { int old = fdsanLevel; fdsanLevel = level; return old; }
