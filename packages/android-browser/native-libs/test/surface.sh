#!/usr/bin/env bash
# A translated library drawing on a SurfaceView (surface/), in motu's own renderer inside WjASM's java.wasm.
#   surface.sh build    the library, its APK, its translation (../apk/translate_apk.py) and the probe's classes
#   surface.sh snapshot the renderer, warm, with the library loaded (three minutes)
#   surface.sh node     from there: pixels written by the library, under Node (which has no WebGL)
#   surface.sh chrome [Pixels|OpenGl]   the same in Chrome, and OpenGL ES (after node, which records the files it reads)
# The site: WjASM's out/nl-android (site.sh). WJASM: WjASM's checkout (default ~/dev/WjASM). APP (WjASM's local.env): an
# Android app with motu's unit-test classpath; its classes are used, not changed.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); S=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P); T=$S/build/nativelib/c/surface; P=$H/surface
SITE=$S/out/nl-android; JARS=("$T/surface.jar")
EXTRA_PROPS="-Djava.library.path=$T/app/lib ${EXTRA_PROPS:-}"
. "$P/lib.sh"
NDK=${NDK:-$HOME/Android/Sdk/ndk/28.2.13676358}/toolchains/llvm/prebuilt/linux-x86_64

case ${1:-} in
  build)
    source "$HOME/emsdk/emsdk_env.sh" > /dev/null 2>&1
    "$NDK/bin/clang" --target=aarch64-linux-android30 -O2 -fPIC -shared "$P/surface.c" -landroid -lEGL -lGLESv2 -Wl,-soname,libsurface_probe.so -o "$T/libsurface_probe.so"
    classes "$T/surface.jar" "" "$P/Probe.kt" "$P/SurfaceProbe.java"
    python3 -c 'import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w") as z: z.write(sys.argv[2], "lib/arm64-v8a/libsurface_probe.so")' "$T/surface.apk" "$T/libsurface_probe.so"
    CAP 6G python3 "$H/../apk/translate_apk.py" "$T/surface.apk" "$T/app"
    ;;
  snapshot) warm nativelib.ProbeKt.Ready ;;
  node) r=0; in_node node nativelib.ProbeKt.Pixels 12 || r=1; judge node || r=1; exit $r ;;
  chrome)
    r=0
    for k in ${2:-Pixels OpenGl}; do
      echo "$k, in Chrome:"
      in_chrome "chrome-$k" "nativelib.ProbeKt.$k" 30 "$T/node-reads.json" || r=1
      judge "chrome-$k" || r=1
    done
    exit $r
    ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
