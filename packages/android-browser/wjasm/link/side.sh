#!/usr/bin/env bash
# libandroid_runtime.so: Robolectric's native runtime (AOSP's libandroid_runtime, hwui, Skia) as a wasm
# SIDE_MODULE, from relocatable archives (aosp-wasm/build.py --jvm --side; with --gl for AOSP_GL).
#   AOSP_SIDE=<dir> [AOSP_GL_SIDE=<dir>] link/side.sh [out.so]     default: $AOSP_SIDE/libandroid_runtime.so
# Then link.sh with ANDROID_SO=<the .so> links java.wasm against it without it (MAIN_MODULE=2: java.wasm
# exports what it imports) and android_onload_side.c loads it before main.
set -euo pipefail
H="$(cd "$(dirname "$0")" && pwd)"            # wjasm/link
A="$(cd "$H/../../aosp-wasm" && pwd)"          # packages/android-browser/aosp-wasm
: "${AOSP_SIDE:?AOSP_SIDE=<the out dir of aosp-wasm/build.py --jvm --side>}"
OUT="${1:-$AOSP_SIDE/libandroid_runtime.so}"
source "$HOME/emsdk/emsdk_env.sh" >/dev/null 2>&1
OTHER=$(ls "$AOSP_SIDE"/lib/*.a | grep -v '/libandroid_runtime\.a$')
# Asyncify instruments this module on its own: what it calls in the program (a lock, a condition wait,
# the JVM through JNI) may park the thread for a snapshot, which it cannot know: every import may unwind.
FLAGS=(-O2 -pthread -fexceptions -sSIDE_MODULE=1 -sASYNCIFY=1 "-sASYNCIFY_IMPORTS=env.*" -Wno-pthreads-mem-growth -Wno-experimental
  ${SIDE_EXTRA_LDFLAGS:-})   # SIDE_EXTRA_LDFLAGS: e.g. --profiling-funcs
if [[ -n "${AOSP_GL_SIDE:-}" ]]; then
  # The GPU pipeline, compiled with hwui's own flags (relocatable, as the rest), and Skia with Ganesh GL.
  HWUI_FLAGS=$(awk '/^build .*\/libhwui\/.*renderthread\/CanvasContext.cpp.o: cc/{getline; sub(/^  flags = /,""); print; exit}' "$AOSP_SIDE/build.ninja")
  eval "em++ $HWUI_FLAGS -DSK_GANESH -DSK_GL -c $A/gl/SkiaWebGLOffscreen.cpp -o $AOSP_GL_SIDE/motu_webgl.o"
  OTHER="$(echo "$OTHER" | grep -v '/libskia\.a$')
$AOSP_GL_SIDE/lib/libskia.a
$AOSP_GL_SIDE/motu_webgl.o"
  # Skia's GPU backend out of Asyncify, as in java.wasm before (asyncify-remove.txt: only the render thread
  # runs it, and it parks only while idle).
  FLAGS+=("-sASYNCIFY_REMOVE=@$H/asyncify-remove.txt")
fi
emcc "${FLAGS[@]}" -Wl,--whole-archive "$AOSP_SIDE/lib/libandroid_runtime.a" -Wl,--no-whole-archive \
  -Wl,--start-group $OTHER -Wl,--end-group -o "$OUT"
ls -la "$OUT"
