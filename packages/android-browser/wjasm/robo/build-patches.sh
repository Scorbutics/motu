#!/usr/bin/env bash
# Robolectric's native-runtime loader for WjASM (robo/patches: DefaultNativeRuntimeLoader, MotuNativeWasm),
# compiled against the app's unit-test classpath and the framework jar, first on run-node.sh's class path.
#   robo/build-patches.sh [out jar]    default: $WJASM/build/robo-patches-sqlite.jar (the loader that knows
#                                      Android's own SQLite; run-node.sh takes it when the engine has SQLite)
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"  # packages/android-browser/wjasm
S="$(cd "${WJASM:-$HOME/dev/WjASM}" 2>/dev/null && pwd -P)"; [[ -f $S/build.sh && -f $S/snap/jvm-node.js ]] || { echo "WJASM=<the WjASM checkout>: $S is not one" >&2; exit 2; }
. "$S/env.sh"  # CLASSPATH_FILE
OUT="${1:-$S/build/robo-patches-sqlite.jar}"
AJ=$(ls "$S"/build/direct-deps/*.jar | head -1)  # robo/build-direct.sh
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
"$S/build/host/images/jdk/bin/javac" -nowarn -Xlint:none --release 17 -d "$T" -cp "$(grep -v '^$' "$CLASSPATH_FILE" | paste -sd:):$AJ" \
  $(find "$R/robo/patches" -name '*.java')
"$S/build/host/images/jdk/bin/jar" --create --file "$OUT.tmp" -C "$T" . && mv "$OUT.tmp" "$OUT"
unzip -l "$OUT" | tail -1
