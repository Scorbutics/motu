#!/usr/bin/env bash
# WjASM's java.wasm that loads translated libraries, with the Android extensions (../ndk/android.inc, ../ndk/opensles.inc, and
# motu's packages/android/ndk/audio.c under OpenSL ES): WjASM's out/nl-android.
#   site.sh    WJASM: WjASM's checkout (default ~/dev/WjASM). MOTU_WJASM: motu's packages/android-browser/wjasm (default this
#   checkout's), for its Asyncify list. NAME: the site's (default android). JIT=1: with sowasm's JIT, for an app's libraries
#   that have no module (WjASM's nativelib/jvm/link.sh). About 5 minutes and 12 GB (MEM: another cap); one java.wasm link at a time.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); S=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P); T=$S/build/nativelib/jvm-android; mkdir -p "$T"
W=$(cd "${MOTU_WJASM:-$(dirname "$0")/../../wjasm}" && pwd)
source "$HOME/emsdk/emsdk_env.sh" > /dev/null 2>&1
emcc -pthread -O2 -fPIC -I"$S/build/wasm/images/static-jdk/include" -I"$S/build/wasm/images/static-jdk/include/linux" \
  -c "$H/../../../android/ndk/audio.c" -o "$T/motu_audio.o"
echo "$T/motu_audio.o" > "$T/extra-link.txt"
systemd-run --user --scope -q -p MemoryMax=${MEM:-12G} -p MemorySwapMax=1G -p CPUQuota=600% \
  env NAME="${NAME:-android}" ASYNCIFY_REMOVE="$W/link/asyncify-remove.txt" EXTENSIONS="$H/../ndk/android.inc $H/../ndk/opensles.inc" EXTRA_LINK="$T/extra-link.txt" BINARYEN_CORES=6 "$S/nativelib/jvm/link.sh"
