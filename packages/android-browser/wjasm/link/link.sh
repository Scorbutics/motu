#!/usr/bin/env bash
# java.wasm with Robolectric's native runtime in it (AOSP's libandroid_runtime, hwui, Skia; aosp-wasm/build.py
# --jvm), linked by WjASM's build.sh through its two extension points: SHIMS (android_onload.c makes it the
# built-in library "android_runtime") and EXTRA_LINK (the archives, in order).
#   AOSP_LIBS=<dir> [AOSP_GL=<dir>] link/link.sh make static-jdk-image     (with SNAP=1, as any WjASM build)
# AOSP_GL=<dir>: the live surface on the GPU (aosp-wasm/gl/SkiaWebGLOffscreen.cpp: WebGL2 on an OffscreenCanvas
#   of hwui's render thread): Skia with its Ganesh GL backend, built by `aosp-wasm/build.py --jvm --gl` into
#   <dir>, in place of the CPU-only one, and the pipeline compiled with hwui's own flags. Evidence frames stay
#   on the CPU raster either way (only the renderer the page arms takes the pipeline).
#   AOSP_GL_LDFLAGS: more link options, e.g. -sFULL_ES2=1.
set -euo pipefail
H="$(cd "$(dirname "$0")" && pwd)"            # wjasm/link
A="$(cd "$H/../../aosp-wasm" && pwd)"          # packages/android-browser/aosp-wasm
S="$(cd "${WJASM:-$HOME/dev/WjASM}" 2>/dev/null && pwd -P)"; [[ -f $S/build.sh && -f $S/snap/jvm-node.js ]] || { echo "WJASM=<the WjASM checkout>: $S is not one" >&2; exit 2; }
: "${AOSP_LIBS:?AOSP_LIBS=<the out dir of aosp-wasm/build.py --jvm>}"
source "$HOME/emsdk/emsdk_env.sh" >/dev/null 2>&1
L="$AOSP_LIBS/wjasm-link.txt"
OTHER=$(ls "$AOSP_LIBS"/lib/*.a | grep -v '/libandroid_runtime\.a$')
{
  echo "# written by $H/link.sh"
  if [[ -n "${AOSP_GL:-}" ]]; then
    HWUI_FLAGS=$(awk '/^build .*\/libhwui\/.*renderthread\/CanvasContext.cpp.o: cc/{getline; sub(/^  flags = /,""); print; exit}' "$AOSP_LIBS/build.ninja")
    eval "em++ $HWUI_FLAGS -DSK_GANESH -DSK_GL -c $A/gl/SkiaWebGLOffscreen.cpp -o $AOSP_GL/motu_webgl.o" >&2
    OTHER="$(echo "$OTHER" | grep -v '/libskia\.a$')
$AOSP_GL/lib/libskia.a
$AOSP_GL/motu_webgl.o"
    for o in -sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 ${AOSP_GL_LDFLAGS:-}; do echo "$o"; done
    # Skia's GPU backend out of Asyncify (asyncify-remove.txt): only the render thread runs it, and an hwui
    # whose render thread parks only while idle (aosp-wasm/patches: host RenderThread.cpp) never parks
    # inside it. An hwui built before that keeps it instrumented.
    # (grep -c reads it all: with pipefail, grep -q closing the pipe early fails the test on SIGPIPE.)
    if [[ "${SNAP:-0}" == 1 && $("$(dirname "$(command -v emcc)")/../bin/llvm-nm" "$AOSP_LIBS/lib/libhwui.a" 2>/dev/null | grep -c " snap_park_only_idle$") -gt 0 ]]; then
      echo "-sASYNCIFY_REMOVE=@$H/asyncify-remove.txt"
    fi
  fi
  echo "-fexceptions"
  echo "-Wl,--whole-archive"; echo "$AOSP_LIBS/lib/libandroid_runtime.a"; echo "-Wl,--no-whole-archive"
  echo "-Wl,--start-group"; echo "$OTHER"; echo "-Wl,--end-group"
} > "$L"
SHIMS="$H/android_onload.c ${SHIMS:-}" EXTRA_LINK="$L" exec bash "$S/build.sh" "$@"
