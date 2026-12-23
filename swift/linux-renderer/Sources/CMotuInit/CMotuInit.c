#include "CMotuInit.h"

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
