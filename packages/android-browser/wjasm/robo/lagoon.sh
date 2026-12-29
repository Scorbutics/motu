#!/usr/bin/env bash
# An app's in-browser lagoon, rebuilt whole: the app compiled, a snapshot taken on its tour, staged where
# `motu lagoon publish` looks ($APP/motu/android/build/lagoon-web). Publishes nothing. About 5 minutes, 12 GB of memory.
#   WJASM=<checkout> APP=<the app's Gradle root> robo/lagoon.sh [steps]     steps: $APP/motu/android/lagoon.tour (robo/tour.js)
# Needs: Node 24, the Android SDK (ANDROID_HOME), a JDK for the app's Gradle, WjASM after `./setup.sh run`, and the engine
# in $WJASM/out/snap-android: built (README), or ENGINE_FROM=<lagoon url> takes it back from a published lagoon.
# env SITE (another engine), GRADLE_ARGS (more arguments for Gradle).
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"  # packages/android-browser/wjasm
[[ -n "${WJASM:-}" ]] && export WJASM="$(cd "$WJASM" && pwd -P)"
[[ -n "${APP:-}" ]] && export APP="$(cd "$APP" && pwd -P)"
S="$(cd "${WJASM:-$HOME/dev/WjASM}" 2>/dev/null && pwd -P)" || { echo "WJASM=<the WjASM checkout>" >&2; exit 2; }
APP=${APP:-$(node "$R/app.js" APP)}; export APP WJASM="$S"
HOME_="${MOTU_HOME:-$APP/motu/android}"
STEPS="${1:-$HOME_/lagoon.tour}"; [[ -f "$STEPS" ]] && STEPS="$(cd "$(dirname "$STEPS")" && pwd)/$(basename "$STEPS")"
SITE="${SITE:-out/snap-android}"
say() { echo "lagoon: $*"; }
fail() { echo "lagoon: $*" >&2; exit 2; }

[[ -f "$STEPS" ]] || fail "no $STEPS: the steps the snapshot is warmed on (robo/tour.js)"
# An older V8 keeps every compiled function's code: killed for memory (12 GB) in the middle of the tour.
[[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 24 ]] || fail "Node 24 or later (this is $(node -v))"
# The snapshot carries the JVM's /tmp, and what is mounted there with it: gigabytes, and it never ends.
for d in "$S" "$APP" "$R"; do [[ "$d" != /tmp/* ]] || fail "$d is under /tmp, which the snapshot would swallow: put it elsewhere"; done
JDK=$(ls -d "$S"/deps/jdk-*/ 2>/dev/null | head -1 || true)
if [[ ! -x "$S/build/host/images/jdk/bin/javac" ]]; then
  [[ -n "$JDK" ]] || fail "no JDK in $S/deps: ./setup.sh run, there"
  mkdir -p "$S/build/host/images"; ln -sfn "${JDK%/}" "$S/build/host/images/jdk"
fi
cd "$S"
if [[ ! -f "$SITE/SHA256SUMS" && -n "${ENGINE_FROM:-}" ]]; then say "the engine, from $ENGINE_FROM"; node "$R/robo/engine-from-lagoon.js" "$ENGINE_FROM" "$SITE"; fi
[[ -f "$SITE/SHA256SUMS" && -f "$SITE/libandroid_runtime.so" ]] || fail "no engine in $S/$SITE: build it (README), or ENGINE_FROM=<a published lagoon>"
(cd "$SITE" && sha256sum --quiet -c SHA256SUMS)

say "the app"
(cd "$APP" && ./gradlew ${GRADLE_ARGS:-} --console=plain -q :app:compileDebugUnitTestKotlin :app:motuClasspath)
V=15-robolectric-14663667-2-i7 J=android-all-instrumented-15-robolectric-14663667-2-i7.jar
D="$HOME/.m2/repository/org/robolectric/android-all-instrumented/$V"
[[ -f "$D/$J" && -f "$D/$J.sha512" ]] || fail "no $D/$J: run the app's renderer once (motu renderer), which fetches it"
# The java tools on the PATH for stage.mjs. A JVM's options in the environment are the wasm JVM's too: not here.
(cd "$APP" && PATH="$S/build/host/images/jdk/bin:$PATH" MOTU_APP_ROOT="$APP" MOTU_WJASM=1 MOTU_NO_BOOT_ARCHIVE=1 node "$R/../stage.mjs")
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
for b in direct patches page; do bash "$R/robo/build-$b.sh"; done

T="$S/out/aot"; mkdir -p "$T/snaps"
# A recorded tour (`recording`) comes first, at the size it was recorded at; the file's steps follow it.
REC=$(sed -n 's/^recording  *//p' "$STEPS" | head -1); [[ -z "$REC" ]] || REC="$(realpath "$(dirname "$STEPS")/$REC")"
[[ -z "$REC" || -f "$REC" ]] || fail "$STEPS: no recording $REC"
SIZE=$(sed -n 's/^display  *//p' "$STEPS" | head -1 | awk -Fx '{ print $1 * 2 "x" $2 * 2 }')  # pixels, at the renderer's density
[[ -n "$SIZE" ]] || fail "$STEPS says no display (display 412x795)"
node "$R/robo/tour.js" "${REC:--}" "$STEPS" > "$T/tour.nrp"
SIZE="$SIZE" node "$R/robo/warm-gestures.js" "$T/tour.nrp" > "$T/lagoon.nrp"
(grep -v '^!snapshot' "$T/lagoon.nrp"; echo '{"type":"shutdown","seq":999999}') > "$T/lagoon-replay.nrp"

export EXTRA_PROPS="-Djit=true -Daot.off=true" DIRECT=1 NATIVE=1 PAGE=1
# run NAME MODE SCRIPT: a step the app refused is a tour that no longer matches it, and a snapshot that is not warm.
run() {
  say "$1 (its log: $T/$1.log)"
  bash "$R/robo/run-node.sh" "$2" "$SITE" "$3" "$T/snaps/lagoon.snap" > "$T/$1.log" 2>&1 || { tail -5 "$T/$1.log" | cut -c1-300 >&2; exit 1; }
  if grep -a '^NRP {"type":"error"' "$T/$1.log" | cut -c1-300 >&2; then echo "lagoon: $STEPS does not match the app any more" >&2; exit 1; fi
}
rm -f "$T/snaps/lagoon.snap" "$T/more-reads.json"
run snapshot snapshot "$T/lagoon.nrp"
JVM_READS="$T/lagoon-reads.json" run replay restore "$T/lagoon-replay.nrp"
node "$R/robo/pack-reads.js" "$T/lagoon-reads.json" "$T/snaps/lagoon.snap" "$T/lagoon.files"
if grep -q '^snapshot *$' "$STEPS"; then
  node "$R/robo/tour.js" --after - "$STEPS" > "$T/more.nrp"
  JVM_READS="$T/more-reads.json" run more restore "$T/more.nrp"
  export AHEAD="$T/more-reads.json"
fi
say "staging"
for f in java.js java.wasm; do [[ "$SITE/$f.br" -nt "$SITE/$f" ]] || ENC=br KEEP=br node aot/compress-site.js "$SITE/$f" > /dev/null; done
node "$R/stage-web.js" "$HOME_/build/lagoon-web" "$T/snaps/lagoon.snap" "$T/lagoon.files"
say "ready. Publish it to a host of your own first, look at it there and run bench/gl-check.js on it; then, from $APP/motu:"
say "  motu lagoon publish --remote <host>"
