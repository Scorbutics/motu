// Android's liblog. The app's native log joins its Java log (android.util.Log), as both reach logd on a device.
// Before the JVM side is attached — the linker logs while it loads the app — lines go to the renderer's own
// stderr, as it was when this library loaded: an app may capture its fd 2 into its log (the Ruby VM does),
// and a log that writes to it would then log itself, forever.
#include "ndk.h"

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int motu_log_java(int prio, const char *tag, const char *text);

static FILE *early;
static int linkerTrace; // the bionic linker logs through here too, a line per relocation: only when asked

__attribute__((constructor)) static void open_early(void) {
    int fd = dup(2);
    early = fd >= 0 ? fdopen(fd, "w") : stderr;
    setvbuf(early, NULL, _IOLBF, 0);
    linkerTrace = getenv("MOTU_LOG_LINKER") != NULL;
}

static const char LEVELS[] = "??VDIWEFS";

int motu_log(int prio, const char *tag, const char *text) {
    // Priorities: 2 VERBOSE, 3 DEBUG, 4 INFO, 5 WARN, 6 ERROR, 7 FATAL.
    if (!linkerTrace && prio < 5 && tag && !strncmp(tag, "[bionic_", 8)) return 1;
    if (motu_log_java(prio, tag, text)) return 1;
    fprintf(early, "%c/%s: %s\n", (prio >= 0 && prio < 9) ? LEVELS[prio] : '?', tag ? tag : "", text ? text : "");
    return 1;
}

int __android_log_write(int prio, const char *tag, const char *text) { return motu_log(prio, tag, text); }
int __android_log_buf_write(int bufID, int prio, const char *tag, const char *text) { (void)bufID; return motu_log(prio, tag, text); }

int __android_log_vprint(int prio, const char *tag, const char *fmt, va_list ap) {
    char buf[4096];
    vsnprintf(buf, sizeof buf, fmt, ap);
    return motu_log(prio, tag, buf);
}

int __android_log_print(int prio, const char *tag, const char *fmt, ...) {
    va_list ap; va_start(ap, fmt);
    int r = __android_log_vprint(prio, tag, fmt, ap);
    va_end(ap);
    return r;
}

int __android_log_buf_print(int bufID, int prio, const char *tag, const char *fmt, ...) {
    (void)bufID;
    va_list ap; va_start(ap, fmt);
    int r = __android_log_vprint(prio, tag, fmt, ap);
    va_end(ap);
    return r;
}

void __android_log_assert(const char *cond, const char *tag, const char *fmt, ...) {
    char buf[4096] = "";
    if (fmt) { va_list ap; va_start(ap, fmt); vsnprintf(buf, sizeof buf, fmt, ap); va_end(ap); }
    char line[4200];
    snprintf(line, sizeof line, "%s%s%s", cond ? "assertion failed: " : "", cond ? cond : "", buf);
    motu_log(7, tag, line);
    abort();
}

int __android_log_is_loggable(int prio, const char *tag, int defaultPrio) { (void)tag; return prio >= defaultPrio; }

NDK_EXPORT(__android_log_write)
NDK_EXPORT(__android_log_buf_write)
NDK_EXPORT(__android_log_vprint)
NDK_EXPORT(__android_log_print)
NDK_EXPORT(__android_log_buf_print)
NDK_EXPORT(__android_log_assert)
NDK_EXPORT(__android_log_is_loggable)
