#include "CMotuInit.h"
#include <stddef.h>

// (From C: Swift would call it by its own convention, two arguments more, which WebAssembly does not let pass.)
extern void *swift_allocObject(const void *metadata, size_t size, size_t alignmentMask);
void *motu_empty_object_make(const void *metadata) { return swift_allocObject(metadata, 16, 15); }

#if defined(__linux__) || defined(__wasi__)
// Swift's runtime (stable ABI): the implementation of a method in a class's table.
extern void *swift_lookUpClassMethod(const void *metadata, const void *method, const void *description);
// Foundation.NSObject.__allocating_init(): its descriptor; and NSObject's own.
extern const char nsobject_init __asm__("$s10Foundation8NSObjectCACycfCTq");
extern const char nsobject __asm__("$s10Foundation8NSObjectCMn");

typedef __attribute__((swiftcall)) void *(*AllocatingInit)(__attribute__((swift_context)) const void *metadata);

void *motu_nsobject_make(const void *metadata) {
    return ((AllocatingInit)swift_lookUpClassMethod(metadata, &nsobject_init, &nsobject))(metadata);
}
#endif

#ifdef __wasi__
// The names of CoreFoundation's run loop modes, which its WebAssembly library leaves out and Foundation's Timer passes:
// the one loop there (AppleAdditions/WASI.swift) reads neither.
const void *const kCFRunLoopDefaultMode = 0;
const void *const kCFRunLoopCommonModes = 0;
#endif
