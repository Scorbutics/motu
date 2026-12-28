#!/usr/bin/env bash
# PSDK's engine, translated, inside WjASM's java.wasm, started as the app does (src/nativelib/EngineProbe.java).
#   engine-jvm.sh [SITE] [-v]     -v: every line Ruby and the engine log. SITE: default WjASM's out/nl-android (../site.sh).
# LIBS: the app's libraries and their modules (../../apk/translate_apk.py APK DIR: DIR/lib; default WjASM's
# build/nativelib/c/app-psdk-modules/lib). WJASM: WjASM's checkout (default ~/dev/WjASM).
set -euo pipefail
A=$(cd "$(dirname "$0")" && pwd); S=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P); SITE=$S/out/nl-android; V=()
LIBS=$(cd "${LIBS:-$S/build/nativelib/c/app-psdk-modules/lib}" && pwd -P)
for a; do [[ $a == -v ]] && V=(v) || SITE=$a; done
O=$S/build/nativelib/c/engine-probe; mkdir -p "$O"
(cd "$A/src" && "$S/build/host/images/jdk/bin/javac" -d "$O" nativelib/EngineProbe.java)
# Ruby's fibers need JSPI, behind a flag in Node 24.
rm -f "$O/probe.txt"; r=0
timeout "${LIMIT:-400}" node --experimental-wasm-jspi "$S/snap/jvm-node.js" run "$SITE" "$O" -Djava.library.path="$LIBS" -cp . nativelib.EngineProbe "${V[@]}" || r=$?
cat "$O/probe.txt"; exit $r
