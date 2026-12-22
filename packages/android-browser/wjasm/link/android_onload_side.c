// Robolectric's native runtime (AOSP's libandroid_runtime, hwui, Skia) as a separate wasm module,
// libandroid_runtime.so (link/side.sh), not linked into java.wasm: AOSP is Apache-2.0 and HotSpot
// GPL-2.0-only, so they stay two programs, as a JVM and a JNI library are on a desktop.
// It is loaded before main, on the main thread, before the JVM exists: every thread then
// loads it first, at the same memory and table bases (Emscripten's dlsync; WjASM's snap.js), and before
// any JIT module takes table slots after it. A restored snapshot does not run it again: its threads reload it
// from the path it was loaded from, which the snapshot's host files must hold.
// MOTU_ANDROID_RUNTIME names it (robo/run-node.sh, through robo/nrp-node.js). System.loadLibrary
// ("android_runtime") still lands on JNI_OnLoad_android_runtime here (a static JDK's built-in library),
// which calls the module's own JNI_OnLoad (HostRuntime.cpp).
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>

typedef struct JavaVM_ JavaVM;
#define JNI_VERSION_1_8 0x00010008

static void* runtime;

// libc++ functions the program re-exports for the module (its own copies of them, as the module's
// relocations name them) are taken from libc++ only when the program itself refers to them: otherwise they
// resolve to the module, and the program, which starts before it, cannot. Referred to here, they come
// from libc++ (link.sh puts it before the module). link.sh's check after the link names any new one.
// (Destructors return this in WebAssembly's C++ ABI.)
extern void* _ZNSt3__215basic_stringbufIcNS_11char_traitsIcEENS_9allocatorIcEEED2Ev(void*);
extern void* _ZNSt3__217__assoc_sub_stateD2Ev(void*);
__attribute__((used)) void* (*const libcxx_kept[])(void*) = {
  _ZNSt3__215basic_stringbufIcNS_11char_traitsIcEENS_9allocatorIcEEED2Ev,
  _ZNSt3__217__assoc_sub_stateD2Ev,
};

// A constructor runs on the main thread before main (which, proxied to a pthread, would make every other
// thread load it after the fact) and after preRun has set the environment.
__attribute__((constructor)) static void load_android_runtime(void) {
  const char* path = getenv("MOTU_ANDROID_RUNTIME");
  if (path == NULL || *path == '\0') return;
  runtime = dlopen(path, RTLD_NOW | RTLD_GLOBAL);
  if (runtime == NULL) fprintf(stderr, "android_runtime: cannot load %s: %s\n", path, dlerror());
}

__attribute__((visibility("default"))) int JNI_OnLoad_android_runtime(JavaVM* vm, void* reserved) {
  if (runtime == NULL) {
    fprintf(stderr, "android_runtime: not loaded (MOTU_ANDROID_RUNTIME is not set)\n");
    return -1;
  }
  int (*onload)(JavaVM*, void*) = (int (*)(JavaVM*, void*)) dlsym(runtime, "JNI_OnLoad");
  if (onload == NULL) {
    fprintf(stderr, "android_runtime: no JNI_OnLoad: %s\n", dlerror());
    return -1;
  }
  int v = onload(vm, reserved);
  return v < 0 ? v : (v < JNI_VERSION_1_8 ? JNI_VERSION_1_8 : v);
}
