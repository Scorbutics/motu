// The rest of what bionic's libc answers differently from glibc's, for the app's code: its ctype tables, errno,
// sysconf's numbering, its locales, assert, the signal tables, fenv's default, and FORTIFY's checks glibc has
// no form of. Only the bionic_ names are exported: the linker looks them up before the plain ones.
#define _GNU_SOURCE
#include <ctype.h>
#include <errno.h>
#include <fenv.h>
#include <locale.h>
#include <netdb.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/select.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

#define BIONIC __attribute__((visibility("default")))

void motu_fortify_overflow(const char *what); // libc.c: FATAL in the log, then abort, as bionic's FORTIFY does

BIONIC int *bionic___errno(void) { return __errno_location(); }
BIONIC int *bionic___get_h_errno(void) { return __h_errno_location(); }
BIONIC unsigned bionic___page_size = 4096;
BIONIC uintptr_t bionic___stack_chk_guard;

// ---- ctype: the tables bionic's ctype.h macros read before API 21, indexed by c + 1 (EOF is -1) ----------
enum { B_U = 0x01, B_L = 0x02, B_N = 0x04, B_S = 0x08, B_P = 0x10, B_C = 0x20, B_X = 0x40, B_B = 0x80 };
BIONIC char bionic__ctype_[1 + 256];
BIONIC short bionic__tolower_tab_[1 + 256];
BIONIC short bionic__toupper_tab_[1 + 256];

// ---- the signal tables ------------------------------------------------------------------------------------
enum { BIONIC_NSIG = 65 };
BIONIC const char *bionic_sys_siglist[BIONIC_NSIG];
BIONIC const char *bionic_sys_signame[BIONIC_NSIG];

__attribute__((constructor)) static void tables(void) {
    bionic__tolower_tab_[0] = bionic__toupper_tab_[0] = -1;
    for (int c = 0; c < 256; c++) {
        int f = 0;
        if (c < 128) { // the C locale: ASCII
            if (isupper(c)) f |= B_U;
            if (islower(c)) f |= B_L;
            if (isdigit(c)) f |= B_N;
            if (isspace(c)) f |= B_S;
            if (ispunct(c)) f |= B_P;
            if (iscntrl(c)) f |= B_C;
            if (isxdigit(c) && !isdigit(c)) f |= B_X;
            if (c == ' ') f |= B_B;
        }
        bionic__ctype_[c + 1] = (char)f;
        bionic__tolower_tab_[c + 1] = (short)(c < 128 ? tolower(c) : c);
        bionic__toupper_tab_[c + 1] = (short)(c < 128 ? toupper(c) : c);
    }
    for (int s = 1; s < BIONIC_NSIG; s++) {
        const char *abbrev = sigabbrev_np(s);
        bionic_sys_signame[s] = abbrev ? abbrev : NULL;
        bionic_sys_siglist[s] = sigdescr_np(s);
    }
    uintptr_t guard;
    __asm__("mov %%fs:0x28, %0" : "=r"(guard)); // where both libcs keep the canary on x86-64
    bionic___stack_chk_guard = guard;
}

// ---- sysconf: bionic numbers its _SC_ names its own way -----------------------------------------------------
static const short sysconfNames[] = { // bionic's number -> glibc's + 1 (0: glibc has no such name)
    [0] = 0 + 1, // _SC_ARG_MAX
    [1] = 36 + 1, // _SC_BC_BASE_MAX
    [2] = 37 + 1, // _SC_BC_DIM_MAX
    [3] = 38 + 1, // _SC_BC_SCALE_MAX
    [4] = 39 + 1, // _SC_BC_STRING_MAX
    [5] = 1 + 1, // _SC_CHILD_MAX
    [6] = 2 + 1, // _SC_CLK_TCK
    [7] = 40 + 1, // _SC_COLL_WEIGHTS_MAX
    [8] = 42 + 1, // _SC_EXPR_NEST_MAX
    [9] = 43 + 1, // _SC_LINE_MAX
    [10] = 3 + 1, // _SC_NGROUPS_MAX
    [11] = 4 + 1, // _SC_OPEN_MAX
    [12] = 88 + 1, // _SC_PASS_MAX
    [13] = 47 + 1, // _SC_2_C_BIND
    [14] = 48 + 1, // _SC_2_C_DEV
    [15] = 96 + 1, // _SC_2_C_VERSION
    [16] = 95 + 1, // _SC_2_CHAR_TERM
    [17] = 49 + 1, // _SC_2_FORT_DEV
    [18] = 50 + 1, // _SC_2_FORT_RUN
    [19] = 52 + 1, // _SC_2_LOCALEDEF
    [20] = 51 + 1, // _SC_2_SW_DEV
    [21] = 97 + 1, // _SC_2_UPE
    [22] = 46 + 1, // _SC_2_VERSION
    [23] = 7 + 1, // _SC_JOB_CONTROL
    [24] = 8 + 1, // _SC_SAVED_IDS
    [25] = 29 + 1, // _SC_VERSION
    [26] = 44 + 1, // _SC_RE_DUP_MAX
    [27] = 5 + 1, // _SC_STREAM_MAX
    [28] = 6 + 1, // _SC_TZNAME_MAX
    [29] = 92 + 1, // _SC_XOPEN_CRYPT
    [30] = 93 + 1, // _SC_XOPEN_ENH_I18N
    [31] = 94 + 1, // _SC_XOPEN_SHM
    [32] = 89 + 1, // _SC_XOPEN_VERSION
    [33] = 90 + 1, // _SC_XOPEN_XCU_VERSION
    [34] = 130 + 1, // _SC_XOPEN_REALTIME
    [35] = 131 + 1, // _SC_XOPEN_REALTIME_THREADS
    [36] = 129 + 1, // _SC_XOPEN_LEGACY
    [37] = 87 + 1, // _SC_ATEXIT_MAX
    [38] = 60 + 1, // _SC_IOV_MAX
    [60] = 60 + 1, // _SC_UIO_MAXIOV
    [39] = 30 + 1, // _SC_PAGESIZE
    [40] = 30 + 1, // _SC_PAGE_SIZE
    [41] = 91 + 1, // _SC_XOPEN_UNIX
    [42] = 125 + 1, // _SC_XBS5_ILP32_OFF32
    [43] = 126 + 1, // _SC_XBS5_ILP32_OFFBIG
    [44] = 127 + 1, // _SC_XBS5_LP64_OFF64
    [45] = 128 + 1, // _SC_XBS5_LPBIG_OFFBIG
    [46] = 23 + 1, // _SC_AIO_LISTIO_MAX
    [47] = 24 + 1, // _SC_AIO_MAX
    [48] = 25 + 1, // _SC_AIO_PRIO_DELTA_MAX
    [49] = 26 + 1, // _SC_DELAYTIMER_MAX
    [50] = 27 + 1, // _SC_MQ_OPEN_MAX
    [51] = 28 + 1, // _SC_MQ_PRIO_MAX
    [52] = 31 + 1, // _SC_RTSIG_MAX
    [53] = 32 + 1, // _SC_SEM_NSEMS_MAX
    [54] = 33 + 1, // _SC_SEM_VALUE_MAX
    [55] = 34 + 1, // _SC_SIGQUEUE_MAX
    [56] = 35 + 1, // _SC_TIMER_MAX
    [57] = 12 + 1, // _SC_ASYNCHRONOUS_IO
    [58] = 15 + 1, // _SC_FSYNC
    [59] = 16 + 1, // _SC_MAPPED_FILES
    [60] = 17 + 1, // _SC_MEMLOCK
    [61] = 18 + 1, // _SC_MEMLOCK_RANGE
    [62] = 19 + 1, // _SC_MEMORY_PROTECTION
    [63] = 20 + 1, // _SC_MESSAGE_PASSING
    [64] = 13 + 1, // _SC_PRIORITIZED_IO
    [65] = 10 + 1, // _SC_PRIORITY_SCHEDULING
    [66] = 9 + 1, // _SC_REALTIME_SIGNALS
    [67] = 21 + 1, // _SC_SEMAPHORES
    [68] = 22 + 1, // _SC_SHARED_MEMORY_OBJECTS
    [69] = 14 + 1, // _SC_SYNCHRONIZED_IO
    [70] = 11 + 1, // _SC_TIMERS
    [71] = 69 + 1, // _SC_GETGR_R_SIZE_MAX
    [72] = 70 + 1, // _SC_GETPW_R_SIZE_MAX
    [73] = 71 + 1, // _SC_LOGIN_NAME_MAX
    [74] = 73 + 1, // _SC_THREAD_DESTRUCTOR_ITERATIONS
    [75] = 74 + 1, // _SC_THREAD_KEYS_MAX
    [76] = 75 + 1, // _SC_THREAD_STACK_MIN
    [77] = 76 + 1, // _SC_THREAD_THREADS_MAX
    [78] = 72 + 1, // _SC_TTY_NAME_MAX
    [79] = 67 + 1, // _SC_THREADS
    [80] = 77 + 1, // _SC_THREAD_ATTR_STACKADDR
    [81] = 78 + 1, // _SC_THREAD_ATTR_STACKSIZE
    [82] = 79 + 1, // _SC_THREAD_PRIORITY_SCHEDULING
    [83] = 80 + 1, // _SC_THREAD_PRIO_INHERIT
    [84] = 81 + 1, // _SC_THREAD_PRIO_PROTECT
    [85] = 68 + 1, // _SC_THREAD_SAFE_FUNCTIONS
    [96] = 83 + 1, // _SC_NPROCESSORS_CONF
    [97] = 84 + 1, // _SC_NPROCESSORS_ONLN
    [98] = 85 + 1, // _SC_PHYS_PAGES
    [99] = 86 + 1, // _SC_AVPHYS_PAGES
    [100] = 149 + 1, // _SC_MONOTONIC_CLOCK
    [101] = 168 + 1, // _SC_2_PBS
    [102] = 169 + 1, // _SC_2_PBS_ACCOUNTING
    [103] = 175 + 1, // _SC_2_PBS_CHECKPOINT
    [104] = 170 + 1, // _SC_2_PBS_LOCATE
    [105] = 171 + 1, // _SC_2_PBS_MESSAGE
    [106] = 172 + 1, // _SC_2_PBS_TRACK
    [107] = 132 + 1, // _SC_ADVISORY_INFO
    [108] = 133 + 1, // _SC_BARRIERS
    [109] = 137 + 1, // _SC_CLOCK_SELECTION
    [110] = 138 + 1, // _SC_CPUTIME
    [111] = 180 + 1, // _SC_HOST_NAME_MAX
    [112] = 235 + 1, // _SC_IPV6
    [113] = 236 + 1, // _SC_RAW_SOCKETS
    [114] = 153 + 1, // _SC_READER_WRITER_LOCKS
    [115] = 155 + 1, // _SC_REGEXP
    [116] = 157 + 1, // _SC_SHELL
    [117] = 159 + 1, // _SC_SPAWN
    [118] = 154 + 1, // _SC_SPIN_LOCKS
    [119] = 160 + 1, // _SC_SPORADIC_SERVER
    [120] = 241 + 1, // _SC_SS_REPL_MAX
    [121] = 173 + 1, // _SC_SYMLOOP_MAX
    [122] = 139 + 1, // _SC_THREAD_CPUTIME
    [123] = 82 + 1, // _SC_THREAD_PROCESS_SHARED
    [124] = 247 + 1, // _SC_THREAD_ROBUST_PRIO_INHERIT
    [125] = 248 + 1, // _SC_THREAD_ROBUST_PRIO_PROTECT
    [126] = 161 + 1, // _SC_THREAD_SPORADIC_SERVER
    [127] = 164 + 1, // _SC_TIMEOUTS
    [128] = 181 + 1, // _SC_TRACE
    [129] = 182 + 1, // _SC_TRACE_EVENT_FILTER
    [130] = 242 + 1, // _SC_TRACE_EVENT_NAME_MAX
    [131] = 183 + 1, // _SC_TRACE_INHERIT
    [132] = 184 + 1, // _SC_TRACE_LOG
    [133] = 243 + 1, // _SC_TRACE_NAME_MAX
    [134] = 244 + 1, // _SC_TRACE_SYS_MAX
    [135] = 245 + 1, // _SC_TRACE_USER_EVENT_MAX
    [136] = 165 + 1, // _SC_TYPED_MEMORY_OBJECTS
    [137] = 237 + 1, // _SC_V7_ILP32_OFF32
    [138] = 238 + 1, // _SC_V7_ILP32_OFFBIG
    [139] = 239 + 1, // _SC_V7_LP64_OFF64
    [140] = 240 + 1, // _SC_V7_LPBIG_OFFBIG
    [141] = 246 + 1, // _SC_XOPEN_STREAMS
    [143] = 185 + 1, // _SC_LEVEL1_ICACHE_SIZE
    [144] = 186 + 1, // _SC_LEVEL1_ICACHE_ASSOC
    [145] = 187 + 1, // _SC_LEVEL1_ICACHE_LINESIZE
    [146] = 188 + 1, // _SC_LEVEL1_DCACHE_SIZE
    [147] = 189 + 1, // _SC_LEVEL1_DCACHE_ASSOC
    [148] = 190 + 1, // _SC_LEVEL1_DCACHE_LINESIZE
    [149] = 191 + 1, // _SC_LEVEL2_CACHE_SIZE
    [150] = 192 + 1, // _SC_LEVEL2_CACHE_ASSOC
    [151] = 193 + 1, // _SC_LEVEL2_CACHE_LINESIZE
    [152] = 194 + 1, // _SC_LEVEL3_CACHE_SIZE
    [153] = 195 + 1, // _SC_LEVEL3_CACHE_ASSOC
    [154] = 196 + 1, // _SC_LEVEL3_CACHE_LINESIZE
    [155] = 197 + 1, // _SC_LEVEL4_CACHE_SIZE
    [156] = 198 + 1, // _SC_LEVEL4_CACHE_ASSOC
    [157] = 199 + 1, // _SC_LEVEL4_CACHE_LINESIZE
};
BIONIC long bionic_sysconf(int name) {
    if (name == 0x9e) return BIONIC_NSIG; // _SC_NSIG, bionic's own
    if (name < 0 || name >= (int)(sizeof sysconfNames / sizeof *sysconfNames) || sysconfNames[name] == 0) {
        errno = EINVAL;
        return -1;
    }
    return sysconf(sysconfNames[name] - 1);
}

// ---- locales: bionic has two, "C" and "C.UTF-8". "" (the environment's) is C.UTF-8, as it is on a device ----
// glibc would answer "" with the host's locale (a French desktop's decimal comma in printf).
static _Atomic int utf8; // the process's locale: C at startup, as on a device
BIONIC char *bionic_setlocale(int category, const char *name) {
    if (category < LC_CTYPE || category > LC_IDENTIFICATION) { errno = EINVAL; return NULL; }
    if (name) {
        int wantUtf8;
        if (!*name || strstr(name, "UTF-8") || strstr(name, "utf8")) wantUtf8 = 1;
        else if (!strcmp(name, "C") || !strcmp(name, "POSIX")) wantUtf8 = 0;
        else { errno = ENOENT; return NULL; }
        if (!setlocale(category, wantUtf8 ? "C.UTF-8" : "C")) return NULL;
        if (category == LC_ALL || category == LC_CTYPE) utf8 = wantUtf8;
    }
    return (char *)(utf8 ? "C.UTF-8" : "C");
}

// ---- assert ---------------------------------------------------------------------------------------------
BIONIC void bionic_android_set_abort_message(const char *message);
BIONIC __attribute__((noreturn)) void bionic___assert2(const char *file, int line, const char *function, const char *expr) {
    char message[1024];
    snprintf(message, sizeof message, "%s:%d: %s: assertion \"%s\" failed", file, line, function, expr);
    fprintf(stderr, "%s\n", message);
    bionic_android_set_abort_message(message);
    abort();
}
BIONIC __attribute__((noreturn)) void bionic___assert(const char *file, int line, const char *message) {
    char full[1024];
    snprintf(full, sizeof full, "%s:%d: %s", file, line, message);
    fprintf(stderr, "%s\n", full);
    bionic_android_set_abort_message(full);
    abort();
}

// bionic's libc maps the property area here; motu's properties are the renderer's (abi.c reads them through the
// JVM), so there is nothing to map. (The loader calls it as libc.so's constructor, as libhybris's does.)
BIONIC int bionic___system_properties_init(void) { return 0; }

BIONIC char *bionic___gnu_strerror_r(int error, char *buf, size_t size) { return strerror_r(error, buf, size); }

// bionic's sigset_t is one unsigned long; glibc refuses 32 and 33 (its own), bionic does not.
BIONIC int bionic_sigaddset(unsigned long *set, int sig) {
    if (sig < 1 || sig > 64) { errno = EINVAL; return -1; }
    *set |= 1UL << (sig - 1);
    return 0;
}
BIONIC int bionic_sigismember(const unsigned long *set, int sig) {
    if (sig < 1 || sig > 64) { errno = EINVAL; return -1; }
    return (*set >> (sig - 1)) & 1;
}

BIONIC int bionic_tkill(pid_t tid, int sig) { return (int)syscall(SYS_tkill, tid, sig); }

// fenv's FE_DFL_ENV is &__fe_dfl_env in bionic (glibc's is a marker, (fenv_t *)-1): the default environment
// itself, in the layout both share on x86-64 (x87 control, status and tags, then MXCSR at byte 28).
BIONIC const struct { uint32_t control, status, tag; char other[16]; uint32_t mxcsr; } bionic___fe_dfl_env = {
    0x037f, 0, 0xffff, {0}, 0x1f80,
};

// ---- FORTIFY: the checked forms only bionic has, in its argument order ---------------------------------------
static void fdCheck(int fd, size_t setSize, const char *what) {
    if (fd < 0 || fd >= FD_SETSIZE) motu_fortify_overflow(what);
    if (setSize < sizeof(fd_set)) motu_fortify_overflow(what);
}
BIONIC void bionic___FD_CLR_chk(int fd, fd_set *set, size_t size) { fdCheck(fd, size, "FD_CLR"); FD_CLR(fd, set); }
BIONIC void bionic___FD_SET_chk(int fd, fd_set *set, size_t size) { fdCheck(fd, size, "FD_SET"); FD_SET(fd, set); }
BIONIC int bionic___FD_ISSET_chk(int fd, const fd_set *set, size_t size) { fdCheck(fd, size, "FD_ISSET"); return FD_ISSET(fd, set); }
BIONIC void *bionic___memchr_chk(const void *s, int c, size_t n, size_t size) {
    if (n > size) motu_fortify_overflow("memchr");
    return (void *)memchr(s, c, n);
}
BIONIC size_t bionic___strlen_chk(const char *s, size_t size) {
    size_t n = strlen(s);
    if (n >= size) motu_fortify_overflow("strlen");
    return n;
}
BIONIC char *bionic___strchr_chk(const char *s, int c, size_t size) {
    for (size_t i = 0; i < size; i++) {
        if (s[i] == (char)c) return (char *)s + i;
        if (!s[i]) return NULL;
    }
    motu_fortify_overflow("strchr");
    return NULL;
}
BIONIC char *bionic___strrchr_chk(const char *s, int c, size_t size) {
    const char *found = NULL;
    for (size_t i = 0; i < size; i++) {
        if (s[i] == (char)c) found = s + i;
        if (!s[i]) return (char *)found;
    }
    motu_fortify_overflow("strrchr");
    return NULL;
}
BIONIC char *bionic___stpncpy_chk2(char *dst, const char *src, size_t n, size_t dstLen, size_t srcLen) {
    if (n > dstLen) motu_fortify_overflow("stpncpy");
    if (n > srcLen && strnlen(src, srcLen) == srcLen) motu_fortify_overflow("stpncpy: read past the source");
    return stpncpy(dst, src, n);
}
BIONIC char *bionic___strncpy_chk2(char *dst, const char *src, size_t n, size_t dstLen, size_t srcLen) {
    if (n > dstLen) motu_fortify_overflow("strncpy");
    if (n > srcLen && strnlen(src, srcLen) == srcLen) motu_fortify_overflow("strncpy: read past the source");
    return strncpy(dst, src, n);
}
BIONIC size_t bionic___strlcpy_chk(char *dst, const char *src, size_t n, size_t dstLen) {
    if (n > dstLen) motu_fortify_overflow("strlcpy");
    return strlcpy(dst, src, n);
}
BIONIC size_t bionic___strlcat_chk(char *dst, const char *src, size_t n, size_t dstLen) {
    if (n > dstLen) motu_fortify_overflow("strlcat");
    return strlcat(dst, src, n);
}
BIONIC mode_t bionic___umask_chk(mode_t mode) {
    if (mode & ~0777) motu_fortify_overflow("umask: mode has bits outside 0777");
    return umask(mode);
}
BIONIC ssize_t bionic___write_chk(int fd, const void *buf, size_t count, size_t size) {
    if (count > size) motu_fortify_overflow("write");
    return write(fd, buf, count);
}
