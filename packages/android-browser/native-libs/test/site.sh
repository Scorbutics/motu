#!/usr/bin/env bash
# WjASM's java.wasm that loads translated libraries, with the Android extension (../ndk/android.inc): WjASM's out/nl-android.
#   site.sh    WJASM: WjASM's checkout (default ~/dev/WjASM). About 5 minutes and 12 GB; one java.wasm link at a time.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); S=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P)
systemd-run --user --scope -q -p MemoryMax=12G -p MemorySwapMax=1G -p CPUQuota=600% \
  env NAME=android EXTENSIONS="$H/../ndk/android.inc" BINARYEN_CORES=6 "$S/nativelib/jvm/link.sh"
