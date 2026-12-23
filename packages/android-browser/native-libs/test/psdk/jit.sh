#!/usr/bin/env bash
# The sample engine with its libraries translated only while they run (sowasm's JIT): no module made for them.
#   jit.sh libs APK   the APK's arm64 libraries, as they are, in $LIBS
#   jit.sh link       WjASM's out/nl-android-jit: ../site.sh with JIT=1 (one java.wasm link at a time)
#   jit.sh snapshot   the engine started in Node, its renderer snapshotted (surface.sh classes, then snapshot)
#   jit.sh node [N]   the game's first N frames (default 150) in Node: $WORK/game.err (no WebGL there: it stops at its first)
#   jit.sh chrome [N] the game in Chrome, N ticks (default 600; the first ~35 come before Ruby has started), each message
#                     with its time: $WORK/chrome.err, the frames judged (../surface/check.py)
# PROPS: the JIT's mode for the snapshot (default -Dsowasm.jit=on,trace). CHROME_ARGS, HANG_PROBE, LIMIT, NO_OUT: chrome.js's.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
export WJASM=${WJASM:-/mnt/dev/WjASM} MOTU_WJASM=${MOTU_WJASM:-/mnt/dev/motu/packages/android-browser/wjasm}
S=$(cd "$WJASM" && pwd -P)
B=$S/build/nativelib/c
export SITE=${SITE:-$S/out/nl-android-jit} WORK=${WORK:-$B/psdk-surface-jit} LIBS=${LIBS:-$B/app-psdk-jit/lib}
case ${1:-} in
  libs)
    mkdir -p "$LIBS" && unzip -o -q -j "$2" 'lib/arm64-v8a/*.so' -d "$LIBS" && ls "$LIBS" ;;
  link)
    NAME=android-jit JIT=1 bash "$H/../site.sh" > "$B/site-android-jit.log" 2>&1 || { tail "$B/site-android-jit.log"; exit 1; }
    ls -la "$SITE/java.wasm" ;;
  snapshot)
    export EXTRA_PROPS="${PROPS:--Dsowasm.jit=on,trace}"
    bash "$H/surface.sh" classes > "$WORK.classes.log" 2>&1 || { tail "$WORK.classes.log"; exit 1; }
    time bash "$H/surface.sh" snapshot ;;
  node)
    time timeout 900 bash "$H/surface.sh" node "${2:-150}"
    grep "jit: so far" "$WORK/game.err" | tail -n 1 ;;
  chrome)
    MEM_LOG=1 LIMIT=${LIMIT:-600} bash "$H/surface.sh" chrome "${2:-600}"; r=$?
    grep -E "Reloading window|rubyvm\] drawn [0-9]+,|crashed|HANG_PROBE" "$WORK/chrome.err" | cut -c1-140
    grep "\[mem\]" "$WORK/chrome.err" | tail -n 1
    exit $r ;;
  *) sed -n 2,8p "$0"; exit 2 ;;
esac
