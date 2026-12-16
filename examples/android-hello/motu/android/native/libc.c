// What bionic's libc does that bionic_translation's libc_bio does not, or does differently: FORTIFY's checked
// calls, which an app built with _FORTIFY_SOURCE (the NDK's default) makes in place of the plain ones,
// strerror_r, and dl_iterate_phdr. Only the bionic_ names are exported (the plain ones are glibc's business):
// bionic_translation's linker looks them up first.
#include "ndk.h"

#include <dlfcn.h>
#include <link.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>

#define BIONIC __attribute__((visibility("default")))

static void overflow(const char *what) {
    char line[128];
    snprintf(line, sizeof line, "%s: prevented write past the end of the buffer", what);
    motu_log(7, "libc", line); // FATAL, then abort: what bionic's FORTIFY does
    abort();
}

BIONIC ssize_t bionic___pwrite_chk(int fd, const void *buf, size_t count, off_t offset, size_t bufSize) {
    if (count > bufSize) overflow("pwrite");
    return pwrite(fd, buf, count, offset);
}

BIONIC ssize_t bionic___sendto_chk(int fd, const void *buf, size_t len, size_t bufSize, int flags,
                                   const struct sockaddr *to, socklen_t toLen) {
    if (len > bufSize) overflow("sendto");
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

// dl_iterate_phdr reports the objects MAPPED in the process, each with its program headers, as bionic's does.
// bionic_translation's also reports its pseudo-libraries (its built-in libdl.so), with none: a caller that
// reads the last header of every object (Tracy's image cache does) then reads before NULL. They are skipped.
typedef int (*PhdrCallback)(struct dl_phdr_info *, size_t, void *);
typedef struct { PhdrCallback callback; void *data; } PhdrWalk;

static int mappedOnly(struct dl_phdr_info *info, size_t size, void *data) {
    PhdrWalk *walk = data;
    if (!info->dlpi_phdr || info->dlpi_phnum == 0) return 0;
    return walk->callback(info, size, walk->data);
}

BIONIC int bionic_dl_iterate_phdr(PhdrCallback callback, void *data) {
    static int (*linkers)(PhdrCallback, void *);
    if (!linkers) {
        void *linker = dlopen("libdl_bio.so.0", RTLD_NOW | RTLD_NOLOAD);
        linkers = linker ? (int (*)(PhdrCallback, void *))dlsym(linker, "bionic_dl_iterate_phdr") : NULL;
        if (!linkers || (void *)linkers == (void *)bionic_dl_iterate_phdr) linkers = (int (*)(PhdrCallback, void *))dl_iterate_phdr;
    }
    PhdrWalk walk = { callback, data };
    return linkers(mappedOnly, &walk);
}
