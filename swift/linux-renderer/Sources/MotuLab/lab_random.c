// THE LAB'S RANDOMNESS: Swift's SystemRandomNumberGenerator, everywhere the app draws from it, as one
// fixed stream. An app that places its first tiles at random (Game2048) shows the same board on the
// iOS lab oracle and on Linux, so the two can be compared pixel for pixel. The stream restarts from
// its seed at every island the renderer builds (motu_lab_random_reset), so a state does not depend on
// the states before it.
//
// Swift's generator reads swift_stdlib_random(buf, n) from the runtime; the call is inlined into the
// app, so it can be replaced from outside the runtime:
//   - iOS (the lab build only): compiled into the lab dylib with -DMOTU_LAB_INTERPOSE, it interposes
//     the runtime's symbol (DYLD_INSERT_LIBRARIES, as lab_font.c).
//   - Linux: compiled into the renderer's executable, whose definition the dynamic linker binds
//     before libswiftCore's.
// Both draw the same bytes: splitmix64, each call filled from whole 64-bit outputs, little-endian.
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

#ifdef MOTU_LAB_INTERPOSE
extern void swift_stdlib_random(void *buf, size_t n);
static void lab_swift_stdlib_random(void *buf, size_t n) { fill(buf, n); }
__attribute__((used)) static const struct { const void *r; const void *o; } interpose_swift_stdlib_random
    __attribute__((section("__DATA,__interpose"))) = {
        (const void *)&lab_swift_stdlib_random, (const void *)&swift_stdlib_random
    };
#else
__attribute__((visibility("default"))) void swift_stdlib_random(void *buf, size_t n) { fill(buf, n); }
#endif
