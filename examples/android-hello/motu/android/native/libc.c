// FORTIFY's checked calls glibc lacks, which an app built with _FORTIFY_SOURCE (the NDK's default) makes in place
// of the plain ones, and bionic's strerror_r. Only the bionic_ names are exported (the plain ones are glibc's
// business): motu's loader looks them up first. The rest of bionic's libc is libc_*.c.
#include "ndk.h"

#include <dlfcn.h>
#include <link.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>

#define BIONIC __attribute__((visibility("default")))

void motu_fortify_overflow(const char *what) {
    char line[128];
    snprintf(line, sizeof line, "%s: prevented write past the end of the buffer", what);
    motu_log(7, "libc", line); // FATAL, then abort: what bionic's FORTIFY does
    abort();
}

BIONIC ssize_t bionic___pwrite_chk(int fd, const void *buf, size_t count, off_t offset, size_t bufSize) {
    if (count > bufSize) motu_fortify_overflow("pwrite");
    return pwrite(fd, buf, count, offset);
}

BIONIC ssize_t bionic___sendto_chk(int fd, const void *buf, size_t len, size_t bufSize, int flags,
                                   const struct sockaddr *to, socklen_t toLen) {
    if (len > bufSize) motu_fortify_overflow("sendto");
    return sendto(fd, buf, len, flags, to, toLen);
}

// bionic's strerror_r is POSIX's: it returns 0 or an error number and always writes buf. glibc's exported
// strerror_r is the GNU one, which returns a char * and may not write buf at all — so libc++'s
// generic_category().message(), which every std::system_error and OpenAL Soft's thread-priority warning
// format through, read a pointer as an error number and called abort(). glibc's POSIX one is __xpg_strerror_r.
extern int __xpg_strerror_r(int error, char *buf, size_t size);

BIONIC int bionic_strerror_r(int error, char *buf, size_t size) {
    return __xpg_strerror_r(error, buf, size);
}
