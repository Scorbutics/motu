#!/usr/bin/env bash
# build/robo-page.jar (PAGE=1): motu's page transport with its natives in Java (robo/page-patches), so
# frames leave the JVM raw (see PageBridge.java). Separate from robo-direct.jar: rebuilding that one
# would change a file every existing snapshot holds open.
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"  # packages/android-browser/wjasm
S="$(cd "${WJASM:-$HOME/dev/WjASM}" 2>/dev/null && pwd -P)"; [[ -f $S/build.sh && -f $S/snap/jvm-node.js ]] || { echo "WJASM=<the WjASM checkout>: $S is not one" >&2; exit 2; }
# PAGE_JAR=<path>: another jar than build/robo-page.jar (a snapshot holds its jar open: one with other
# page natives goes beside it, never over it).
J="${PAGE_JAR:-$S/build/robo-page.jar}"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
"$S/build/host/images/jdk/bin/javac" --release 11 -nowarn -d "$T" $(find "$R/robo/page-patches" -name '*.java')
"$S/build/host/images/jdk/bin/jar" --create --date=2010-01-01T00:00:02Z --file "$J.tmp" -C "$T" .
mv -f "$J.tmp" "$J"
unzip -l "$J" | tail -1
