#!/usr/bin/env bash
# A lagoon renderer for an app that ships arm64 native libraries: WjASM's java.wasm with sowasm's JIT, a snapshot warmed
# with the libraries loaded, staged as one directory for `motu lagoon publish --native-web`.
#   stage.sh APP READY [OUT]
# APP: the app's Gradle root, built and staged first (./gradlew :app:motuClasspath, then MOTU_NATIVE_LIBS=translate
# node packages/android-browser/stage.mjs). READY: a composable (package.FileKt.Name) that loads the app's libraries and
# starts no thread of its own: a snapshot cannot hold one, so whatever starts one runs after the restore, in the page.
# LAUNCH=1: a lagoon of app screens (nativeApp), whose page launches the app after the restore: the replay launches it
# too (its native threads run there, after the snapshot), so the files a launch reads are packed with the snapshot.
# OUT: the staged directory (default the app's motu/android/build/lagoon-web, where lagoon.config.json's native.web looks).
# SITE: the java.wasm site (default WjASM's out/nl-android-jit: ../test/site.sh with NAME=android-jit JIT=1). WJASM:
# WjASM's checkout. Work files go to WjASM's build/nativelib/lagoon/<app folder>.
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); P=$(cd "$H/../.." && pwd)  # packages/android-browser
APP=$(cd "$1" && pwd); READY=$2; NAME=$(basename "$APP")
S=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P); SITE=$(cd "${SITE:-$S/out/nl-android-jit}" && pwd -P)
OUT=$(realpath -m "${3:-$APP/motu/android/build/lagoon-web}"); T=$S/build/nativelib/lagoon/$NAME; mkdir -p "$T"
WEB=$APP/motu/android/build/web
[[ -d $WEB/lib && -d $WEB/native ]] || { echo "stage.sh: $WEB has no lib/ or native/: MOTU_NATIVE_LIBS=translate node $P/stage.mjs first" >&2; exit 1; }
ID=$(sed -n 's/.*applicationId *=\{0,1\} *["'"'"']\([^"'"'"']*\)["'"'"'].*/\1/p' "$APP"/app/build.gradle* 2>/dev/null | head -n 1)
[[ -n $ID ]] || { echo "stage.sh: no applicationId in $APP/app/build.gradle(.kts)" >&2; exit 1; }

# The libraries without their debug sections (sowasm reads the dynamic symbols and .eh_frame, not DWARF): the host files
# a published lagoon may serve.
NDK=${NDK:-$HOME/Android/Sdk/ndk/28.2.13676358}/toolchains/llvm/prebuilt/linux-x86_64
mkdir -p "$T/lib"
for so in "$WEB"/lib/*.so; do "$NDK/bin/llvm-strip" --strip-debug "$so" -o "$T/lib/$(basename "$so")"; done
ls -la "$T/lib" | awk 'NR > 1 {print "  " $5, $NF}'
# Every import of the libraries against what the site's runtime answers (its sowasm.provided, from WjASM's link.sh): one
# nothing answers would stop the page the first time it is called, so it stops the build here. IMPORTS=warn: report and go
# on (a library may import what it never calls).
if [[ -f $SITE/sowasm.provided ]]; then
  python3 "$S/nativelib/sowasm/tools/imports.py" --provided "$SITE/sowasm.provided" "$T"/lib/*.so ||
    [[ ${IMPORTS:-} == warn ]] || { echo "stage.sh: the libraries import what $SITE's runtime lacks (above); IMPORTS=warn to stage anyway" >&2; exit 1; }
else
  echo "stage.sh: $SITE has no sowasm.provided (linked before WjASM's link.sh wrote one): imports not checked" >&2
fi

export WJASM=$S APP CLASSPATH_FILE=$APP/motu/android/build/classpath.txt WEBN=$WEB/native
export JVM_MOUNTS=$S,$APP,$HOME/.gradle,$HOME/.m2,$(dirname "$SITE")
# What Java answers on an arm64 phone (the wasm JVM says "emscripten", which an app's own checks may refuse); the app's
# libraries; sowasm's JIT on.
export EXTRA_PROPS="-Djit=true -Daot.off=true -Dos.name=Linux -Dos.arch=aarch64 -Djava.library.path=$T/lib -Dsowasm.jit=on ${EXTRA_PROPS:-}"
R=$P/wjasm/robo
tour() {  # the messages a lagoon's first visit sends, READY mounted, and the phone turned both ways: a first turn
          # whose code is not in the snapshot reads it file by file while the person waits (17 to 25 s for PSDK)
  echo '{"type":"hello","expect":"'"$ID"'","seq":1}'
  echo '{"type":"display","reset":true,"seq":2}'
  echo '{"type":"mount","seq":3,"slot":"ready","target":"'"$READY"'","seed":{},"frame":"none"}'
  echo '{"type":"tick","dtMs":16,"slot":"ready","seq":4}'
  echo '{"type":"display","width":640,"height":360,"slot":"ready","seq":6}'
  echo '{"type":"tick","dtMs":16,"slot":"ready","seq":7}'
  echo '{"type":"display","width":360,"height":640,"slot":"ready","seq":8}'
  echo '{"type":"tick","dtMs":16,"slot":"ready","seq":9}'
  echo '{"type":"unmount","slot":"ready","seq":5}'
}
launch() {  # the app launched as a page launches it, given 6 s, then turned both ways
  echo '{"type":"app","action":"launch","fresh":true,"picture":true,"slot":"app","seq":10}'
  for i in $(seq 11 70); do echo '{"type":"tick","dtMs":100,"slot":"app","seq":'"$i"'}'; done
  echo '{"type":"display","width":640,"height":360,"app":true,"slot":"app","seq":71}'
  for i in $(seq 72 77); do echo '{"type":"tick","dtMs":100,"slot":"app","seq":'"$i"'}'; done
  echo '{"type":"display","width":360,"height":640,"app":true,"slot":"app","seq":78}'
  for i in $(seq 79 84); do echo '{"type":"tick","dtMs":100,"slot":"app","seq":'"$i"'}'; done
}
{ tour; echo '!snapshot'; } > "$T/warm.nrp"
{ tour | sed 's/"seq":\([0-9]*\)/"seq":1\1/'; [[ ${LAUNCH:-0} == 1 ]] && launch | sed 's/"seq":\([0-9]*\)/"seq":2\1/'; echo '{"type":"shutdown","seq":99}'; } > "$T/replay.nrp"

SNAP=$T/warm.snap; rm -f "$SNAP"
DIRECT=1 NATIVE=1 PAGE=1 NODE_FLAGS=--no-warnings timeout 1500 bash "$R/run-node.sh" snapshot "$SITE" "$T/warm.nrp" "$SNAP" > "$T/snapshot.log" 2>&1 ||
  { tail -n 25 "$T/snapshot.log" | cut -c1-260; exit 1; }
grep -a '"type":"error"' "$T/snapshot.log" && { echo "stage.sh: the renderer answered an error (see $T/snapshot.log)"; exit 1; }
grep -a "snapshot at" "$T/snapshot.log" | cut -c1-160
# Which host files a restore reads: the same tour again on the restored snapshot.
WS=$(ls -d "$P"/../../node_modules/.pnpm/ws@*/node_modules 2>/dev/null | tail -n 1)
JVM_READS=$T/reads.json NODE_PATH=$WS${NODE_PATH:+:$NODE_PATH} DIRECT=1 NATIVE=1 PAGE=1 NODE_FLAGS=--no-warnings timeout 900 bash "$R/run-node.sh" restore "$SITE" "$T/replay.nrp" "$SNAP" > "$T/replay.out" 2> "$T/replay.err" ||
  { tail -n 25 "$T/replay.err" | cut -c1-260; exit 1; }
grep -a '"type":"error"' "$T/replay.out" && { echo "stage.sh: the restored renderer answered an error (see $T/replay.out)"; exit 1; }
node "$R/pack-reads.js" "$T/reads.json" "$SNAP" "$T/warm.files" | tail -n 1
rm -rf "$OUT"; node "$P/wjasm/stage-web.js" "$OUT" "$SNAP" "$T/warm.files" | tail -n 2
echo "staged: $OUT (motu lagoon publish --native-web $OUT, from $APP/motu)"
