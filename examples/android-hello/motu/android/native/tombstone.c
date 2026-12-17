// What Android's debuggerd does when a process aborts: a TOMBSTONE — the thread, the signal, the abort
// message, the frames — where a developer finds it, instead of a process that just vanished (libc++'s
// std::abort() and bionic_translation's abort message, printf()ed to a stdout nobody flushes, say nothing).
//
// Written to $MOTU_TOMBSTONES/tombstone_<pid>_<tid> (motu.gradle prints it, symbolized, once the process is
// gone) and to stderr. An app's own handler, installed later, comes first, as on Android.
//
// SIGSEGV, SIGBUS, SIGILL and SIGFPE are the JVM's first: its own faults (a null check, a safepoint poll) are
// part of how it runs. With libjsig in the process (motu.gradle preloads it whenever the app has native
// libraries) a handler installed after the JVM's is CHAINED: the JVM calls it for a fault that is not its own.
// The tombstone is written, then the handler steps aside (SIG_DFL, which libjsig records as the chained one)
// and returns; the instruction faults again, the JVM finds nothing chained, and writes its hs_err as it would
// have. Without libjsig, a handler here would replace the JVM's, so none is installed.
//
// The frames are the exact pc, then every stack word that points into code: a SCAN, not an unwind (the
// libraries loaded by bionic_translation's linker are not in the dynamic loader's list, so no unwinder here
// knows them) — the real callers are among them, with stale words between. The tombstone says so.
//
// Async-signal-safe: static buffers, raw syscalls — the failing thread may have almost no stack left.
#define _GNU_SOURCE
#include "ndk.h"

#include <dlfcn.h>
#include <fcntl.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <ucontext.h>
#include <unistd.h>

#define BIONIC __attribute__((visibility("default")))

static char abortMessage[1024];
static char maps[1 << 20];
static char dir[512];
static int out[2] = { -1, -1 };

/** bionic keeps the message for the tombstone; libc++abi and others set it just before abort(). */
BIONIC void bionic_android_set_abort_message(const char *message) {
    if (!message || abortMessage[0]) return; // the first one wins, as bionic's
    size_t n = strlen(message);
    if (n >= sizeof abortMessage) n = sizeof abortMessage - 1;
    memcpy(abortMessage, message, n);
    abortMessage[n] = 0;
}

static void put(const char *s, size_t n) {
    for (int i = 0; i < 2; i++) if (out[i] >= 0) (void)!write(out[i], s, n);
}
static void puts_(const char *s) { put(s, strlen(s)); }
static void putNum(uintptr_t v, int base, int width) {
    char b[24]; int i = 23; b[i] = 0;
    do { b[--i] = "0123456789abcdef"[v % (uintptr_t)base]; v /= (uintptr_t)base; width--; } while ((v || width > 0) && i > 0);
    puts_(b + i);
}
static uintptr_t hex(const char **p) {
    uintptr_t v = 0;
    for (;; (*p)++) {
        char c = **p;
        int d = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
        if (d < 0) return v;
        v = v * 16 + (uintptr_t)d;
    }
}

/** Where [file] is loaded: its mapping at file offset 0 (a shared library's first segment is at address 0) — the
 *  nearest below [address], since a linker may map a file at offset 0 more than once (to read its headers). */
static uintptr_t loadBase(const char *file, size_t fileLen, uintptr_t address) {
    uintptr_t best = 0;
    for (const char *line = maps; *line; ) {
        const char *end = strchr(line, '\n');
        if (!end) end = line + strlen(line);
        const char *p = line;
        uintptr_t lo = hex(&p); p++; hex(&p); p += 6;
        uintptr_t off = hex(&p);
        if (off == 0 && lo <= address && lo > best && (size_t)(end - line) > fileLen && memcmp(end - fileLen, file, fileLen) == 0 && end[-fileLen - 1] == ' ') best = lo;
        line = *end ? end + 1 : end;
    }
    return best;
}

/** The executable mapping holding [address]: its file and the address relative to where the file is loaded
 *  (what Android's tombstones print, and what a symbolizer reads). */
static int locate(uintptr_t address, const char **file, size_t *fileLen, uintptr_t *offset) {
    for (const char *line = maps; *line; ) {
        const char *end = strchr(line, '\n');
        if (!end) end = line + strlen(line);
        const char *p = line;
        uintptr_t lo = hex(&p); p++;
        uintptr_t hi = hex(&p); p++;
        const char *perm = p; p += 5;
        uintptr_t off = hex(&p);
        if (perm[2] == 'x' && lo <= address && address < hi) {
            const char *name = strchr(p, '/');
            if (!name || name > end) { name = end; while (name > line && name[-1] != ' ') name--; }
            *file = name; *fileLen = (size_t)(end - name);
            uintptr_t base = *fileLen ? loadBase(name, *fileLen, address) : 0;
            *offset = base && base <= lo ? address - base : address - lo + off;
            return 1;
        }
        line = *end ? end + 1 : end;
    }
    return 0;
}

static void frame(int n, uintptr_t address) {
    const char *file; size_t len; uintptr_t offset;
    if (!locate(address, &file, &len, &offset) || len == 0) return; // code with no file: the JIT's
    puts_("      #"); putNum((uintptr_t)n, 10, 2); puts_(" pc "); putNum(offset, 16, 16); puts_("  ");
    put(file, len); puts_("\n");
}

static const char *signalName(int sig) {
    switch (sig) {
    case SIGABRT: return "SIGABRT";
    case SIGSEGV: return "SIGSEGV";
    case SIGBUS: return "SIGBUS";
    case SIGILL: return "SIGILL";
    case SIGFPE: return "SIGFPE";
    default: return "?";
    }
}

/** The si_code, named as debuggerd names it. */
static const char *codeName(int sig, int code) {
    if (code == SI_USER) return "SI_USER";
    if (code == SI_TKILL) return "SI_TKILL";
    if (code == SI_QUEUE) return "SI_QUEUE";
    switch (sig) {
    case SIGSEGV: return code == SEGV_MAPERR ? "SEGV_MAPERR" : code == SEGV_ACCERR ? "SEGV_ACCERR" : "?";
    case SIGBUS: return code == BUS_ADRALN ? "BUS_ADRALN" : code == BUS_ADRERR ? "BUS_ADRERR" : code == BUS_OBJERR ? "BUS_OBJERR" : "?";
    case SIGILL: return code == ILL_ILLOPC ? "ILL_ILLOPC" : code == ILL_ILLOPN ? "ILL_ILLOPN" : code == ILL_ILLADR ? "ILL_ILLADR"
                      : code == ILL_ILLTRP ? "ILL_ILLTRP" : code == ILL_PRVOPC ? "ILL_PRVOPC" : code == ILL_PRVREG ? "ILL_PRVREG"
                      : code == ILL_COPROC ? "ILL_COPROC" : code == ILL_BADSTK ? "ILL_BADSTK" : "?";
    case SIGFPE: return code == FPE_INTDIV ? "FPE_INTDIV" : code == FPE_INTOVF ? "FPE_INTOVF" : code == FPE_FLTDIV ? "FPE_FLTDIV"
                      : code == FPE_FLTOVF ? "FPE_FLTOVF" : code == FPE_FLTUND ? "FPE_FLTUND" : code == FPE_FLTRES ? "FPE_FLTRES"
                      : code == FPE_FLTINV ? "FPE_FLTINV" : code == FPE_FLTSUB ? "FPE_FLTSUB" : "?";
    default: return "?";
    }
}

static volatile sig_atomic_t written;

static void onSignal(int sig, siginfo_t *info, void *context) {
    ucontext_t *uc = context;
    if (written) { // a second thread failing while the first writes: leave it to the JVM, or to the abort
        if (sig != SIGABRT) { signal(sig, SIG_DFL); return; }
    }
    written = 1;
    signal(SIGPIPE, SIG_IGN); // stderr may be a pipe whose reader is gone
    pid_t pid = getpid(), tid = gettid();
    if (dir[0]) {
        char path[600]; size_t n = strlen(dir);
        memcpy(path, dir, n); memcpy(path + n, "/tombstone_", 11); n += 11;
        char num[24]; int i = 23; num[i] = 0; uintptr_t v = (uintptr_t)pid; do { num[--i] = (char)('0' + v % 10); v /= 10; } while (v);
        size_t k = strlen(num + i); memcpy(path + n, num + i, k); n += k; path[n++] = '_';
        i = 23; v = (uintptr_t)tid; do { num[--i] = (char)('0' + v % 10); v /= 10; } while (v);
        k = strlen(num + i); memcpy(path + n, num + i, k); n += k; path[n] = 0;
        out[0] = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
    }
    out[1] = 2;

    int fd = open("/proc/self/maps", O_RDONLY | O_CLOEXEC);
    size_t n = 0; ssize_t r;
    if (fd >= 0) {
        while (n < sizeof maps - 1 && (r = read(fd, maps + n, sizeof maps - 1 - n)) > 0) n += (size_t)r;
        close(fd);
    }
    maps[n] = 0;

    char name[17] = "";
    prctl(PR_GET_NAME, name);
    puts_("*** *** *** *** *** *** *** *** *** *** *** *** *** *** *** ***\n");
    puts_("pid: "); putNum((uintptr_t)pid, 10, 0); puts_(", tid: "); putNum((uintptr_t)tid, 10, 0);
    puts_(", name: "); puts_(name); puts_("\n");
    puts_("signal "); putNum((uintptr_t)sig, 10, 0); puts_(" ("); puts_(signalName(sig)); puts_("), code ");
    putNum((uintptr_t)(unsigned)info->si_code, 10, 0); puts_(" ("); puts_(codeName(sig, info->si_code)); puts_(")");
    if (info->si_code <= 0) { puts_(", from pid "); putNum((uintptr_t)info->si_pid, 10, 0); }
    else if (sig != SIGABRT) { puts_(", fault addr 0x"); putNum((uintptr_t)info->si_addr, 16, 0); }
    puts_("\n");
    if (abortMessage[0]) { puts_("Abort message: '"); puts_(abortMessage); puts_("'\n"); }
    puts_("\nbacktrace (the pc, then stack words that point into code: a scan, not an unwind; stale words among the callers):\n");

    uintptr_t sp = (uintptr_t)uc->uc_mcontext.gregs[REG_RSP];
    frame(0, (uintptr_t)uc->uc_mcontext.gregs[REG_RIP]);
    uintptr_t stackEnd = 0; // the scan stops at the end of the stack's own mapping
    for (const char *line = maps; *line; ) {
        const char *p = line;
        uintptr_t lo = hex(&p); p++;
        uintptr_t hi = hex(&p);
        if (lo <= sp && sp < hi) { stackEnd = hi; break; }
        const char *end = strchr(line, '\n');
        line = end ? end + 1 : line + strlen(line);
    }
    int shown = 1;
    for (uintptr_t a = sp; a + sizeof(uintptr_t) <= stackEnd && shown < 64; a += sizeof(uintptr_t)) {
        const char *file; size_t len; uintptr_t offset;
        uintptr_t word = *(uintptr_t *)a;
        if (locate(word, &file, &len, &offset) && len > 0) frame(shown++, word);
    }
    puts_("\n");
    if (out[0] >= 0) close(out[0]);

    if (sig != SIGABRT) {
        // Step aside and return: the instruction faults again, and the JVM (finding nothing chained) reports it.
        signal(sig, SIG_DFL);
        return;
    }
    signal(SIGABRT, SIG_DFL); // and die of it, as the process would have
    raise(SIGABRT);
}

void motu_tombstone_attach(void) {
    const char *where = getenv("MOTU_TOMBSTONES");
    if (where && strlen(where) < sizeof dir) strcpy(dir, where);
    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sa.sa_sigaction = onSignal;
    sa.sa_flags = SA_SIGINFO | SA_ONSTACK;
    sigaction(SIGABRT, &sa, NULL);
    if (!dlsym(RTLD_DEFAULT, "JVM_begin_signal_setting")) return; // no libjsig: the faults stay the JVM's alone
    static const int faults[] = { SIGSEGV, SIGBUS, SIGILL, SIGFPE };
    for (size_t i = 0; i < sizeof faults / sizeof *faults; i++) sigaction(faults[i], &sa, NULL);
}
