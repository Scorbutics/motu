// THE LAB'S RANDOMNESS: what Swift's SystemRandomNumberGenerator draws, as one fixed stream. An app
// that places its first tiles at random (Game2048) shows the same board on the iOS lab oracle and on
// Linux, so the two can be compared pixel for pixel. The stream restarts from its seed at every
// island the renderer builds (motu_lab_random_reset), so a state does not depend on the states
// before it.
//
// The generator reads the runtime's swift_stdlib_random, inside libswiftCore, which asks the system
// for bytes: arc4random_buf on Darwin, the getrandom system call on Linux. That call leaves the
// library, so it can be answered from outside it, and only when libswiftCore asks (everything else
// in the process keeps the system's randomness):
//   - iOS (the lab build only): compiled into the lab dylib with -DMOTU_LAB_INTERPOSE, it interposes
//     arc4random_buf (DYLD_INSERT_LIBRARIES, as lab_font.c).
//   - Linux: compiled into the renderer's executable, its syscall is the one libswiftCore binds.
// Both draw the same bytes: splitmix64, each request filled from whole 64-bit outputs, little-endian.
// Not on WASI (a person's browser, nothing to compare): the apps draw the browser's own randomness.
#ifdef __wasi__
void motu_lab_random_reset(void) {}
#else
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define MOTU_LAB_SEED 0x6d6f74752d6c6162ULL /* "motu-lab" */

static uint64_t state = MOTU_LAB_SEED;

__attribute__((visibility("default"))) void motu_lab_random_reset(void) {
    state = MOTU_LAB_SEED;
}

static uint64_t next(void) {
    uint64_t z = (state += 0x9e3779b97f4a7c15ULL);
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

static void fill(void *buf, size_t n) {
    unsigned char *out = buf;
    while (n > 0) {
        uint64_t v = next();
        unsigned char bytes[8];
        for (int i = 0; i < 8; i++) bytes[i] = (unsigned char)(v >> (8 * i));
        size_t k = n < 8 ? n : 8;
        memcpy(out, bytes, k);
        out += k;
        n -= k;
    }
}

/// Whether the code at `address` is Swift's runtime. The runtime asks from one place: the answer for it is kept, for
/// `dladdr` searches a whole symbol table (an app that draws a million random colours took over a minute).
static int in_swift_runtime(const void *address) {
    static const void *known;
    if (address == __atomic_load_n(&known, __ATOMIC_RELAXED)) return 1;
    Dl_info info;
    if (!(dladdr(address, &info) && info.dli_fname && strstr(info.dli_fname, "libswiftCore"))) return 0;
    __atomic_store_n(&known, address, __ATOMIC_RELAXED);
    return 1;
}

#ifdef MOTU_LAB_INTERPOSE
#include <stdlib.h>

static void lab_arc4random_buf(void *buf, size_t n) {
    if (in_swift_runtime(__builtin_return_address(0))) fill(buf, n);
    else arc4random_buf(buf, n); // within this library the name is the system's own
}

__attribute__((used)) static const struct { const void *r; const void *o; } interpose_arc4random_buf
    __attribute__((section("__DATA,__interpose"))) = {
        (const void *)&lab_arc4random_buf, (const void *)&arc4random_buf
    };
#else
#include <sys/syscall.h>

typedef long (*syscall_fn)(long, ...);

__attribute__((visibility("default"))) long syscall(long number, ...) {
    va_list ap;
    va_start(ap, number);
    long a[6];
    for (int i = 0; i < 6; i++) a[i] = va_arg(ap, long);
    va_end(ap);
    if (number == SYS_getrandom && in_swift_runtime(__builtin_return_address(0))) {
        fill((void *)a[0], (size_t)a[1]);
        return a[1];
    }
    static syscall_fn system_syscall;
    if (!system_syscall) system_syscall = (syscall_fn)dlsym(RTLD_NEXT, "syscall");
    return system_syscall(number, a[0], a[1], a[2], a[3], a[4], a[5]);
}
#endif
#endif // __wasi__
