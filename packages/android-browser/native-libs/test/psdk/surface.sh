#!/usr/bin/env bash
# PSDK's engine drawing on the app's own SurfaceView, in motu's renderer inside java.wasm (surface/Engine.kt, drawing.rb).
#   surface.sh classes    from the app's published libraries (its Gradle cache); LITERGSS: their version
#   surface.sh snapshot   the renderer, warm, with the library loaded
#   surface.sh chrome [COUNT]   the engine drawing: OpenGL ES, so only in Chrome. The first seconds are black: it starts Ruby
#   surface.sh speed [FRAMES]   what a frame costs the engine: no limit of 60 a second; on a quiet machine
#   surface.sh played   sound and touch (surface/played.rb): a tone in the page's speaker, and a finger down, moved and up
# LIBS: the app's libraries and their modules (../../apk/translate_apk.py APK DIR: DIR/lib; default WjASM's
# build/nativelib/c/app-psdk-modules/lib), loaded by WjASM's out/nl-android (../site.sh). WJASM: WjASM's checkout.
# MOTU_WJASM: motu's packages/android-browser/wjasm (default this checkout's). SITE: another java.wasm site (default
# WjASM's out/nl-android); WORK: the work folder (its snapshot belongs to the site).
set -euo pipefail
A=$(cd "$(dirname "$0")" && pwd); S=$(cd "${WJASM:-$HOME/dev/WjASM}" && pwd -P); T=${WORK:-$S/build/nativelib/c/psdk-surface-modules}
SITE=${SITE:-$S/out/nl-android}; LIBS=${LIBS:-$S/build/nativelib/c/app-psdk-modules/lib}
EXTRA_PROPS="-Djava.library.path=$(cd "$LIBS" && pwd -P) ${EXTRA_PROPS:-}"
LITERGSS=${LITERGSS:-1.17.12}
JARS=("$T/probe.jar" "$T/rubyvm.jar" "$T/host.jar")
EXTRA_PROPS="-Xlog:gc:stderr ${EXTRA_PROPS:-}"  # in the snapshot, so in what is restored from it
. "$A/../surface/lib.sh"
case ${1:-} in
  classes)
    G=$HOME/.gradle/caches/modules-2/files-2.1
    unzip -p "$(ls "$G"/com.scorbutics.rubyvm/rgss-runtime-android/"$LITERGSS"-ruby3.0/*/*.aar)" classes.jar > "$T/rubyvm.jar"
    unzip -p "$(ls "$G"/com.scorbutics.litergss/litergss-host-android/"$LITERGSS"/*/*.aar)" classes.jar > "$T/host.jar"
    classes "$T/probe.jar" "$T/rubyvm.jar:$T/host.jar" "$A/surface/Engine.kt"
    "$JDK/bin/jar" --update --file "$T/probe.jar" -C "$A/surface" drawing.rb -C "$A/surface" played.rb
    ;;
  snapshot) warm psdk.probe.EngineKt.Ready ;;
  chrome)
    r=0
    in_node reads psdk.probe.EngineKt.Ready 1 || r=1  # (which files a restored renderer reads)
    in_chrome chrome psdk.probe.EngineKt.Game "${2:-150}" "$T/reads-reads.json" || r=1
    grep -h '\[engine\]' "$T/chrome.err" | tail -n 20 || true
    judge chrome || r=1
    exit $r
    ;;
  node)  # The game's first COUNT frames (default 150) in Node, from the snapshot: game.txt, game.err (as for a profile of
    # the libraries, EXTRA_PROPS=-Dsowasm.jit=on,profile)
    in_node game psdk.probe.EngineKt.Game "${2:-150}" ;;
  speed)  # It ends before the script's "shutdown": the renderer then takes no more frames, and the engine's fill the memory.
    n=${2:-6000}
    in_node reads psdk.probe.EngineKt.Ready 1
    MEM_LOG=1 STOP_AT="message=drawn $n," in_chrome speed psdk.probe.EngineKt.Uncapped 5000 "$T/reads-reads.json"
    grep -oE 'message=drawn [0-9]+, [0-9.]+' "$T/speed.err" | awk '$2 + 0 > 600 {print $3}' | sort -n |
      awk '{a[NR] = $1; s += $1} END {if (!NR) exit 1; print NR " times 60 frames: mean " s / NR ", median " a[int((NR + 1) / 2)] ", least " a[1] ", most " a[NR] " ms a frame"}'
    grep -o '\[mem\].*' "$T/speed.err" | tail -n 1
    ;;
  played)  # 6 s of frames, a finger at window (100, 300) moved to (300, 310) and lifted, 2 s more
    in_node reads psdk.probe.EngineKt.Ready 1
    { echo '{"type":"mount","seq":3,"slot":"p","target":"psdk.probe.EngineKt.Played","seed":{},"frame":"none"}'; q=4
      tick() { for ((i = 0; i < $1; i++)); do echo '{"type":"tick","seq":'$q',"dtMs":16}'; q=$((q + 1)); done; }
      input() { echo '{"type":"input","seq":'$q',"slot":"p","action":"pointer",'"$1"'}'; q=$((q + 1)); }
      tick 360; input '"phase":"down","x":100,"y":300'; tick 5; input '"phase":"move","x":300,"y":310'; tick 5
      input '"phase":"up"'; tick 120; echo '{"type":"shutdown","seq":'$q'}'; } > "$T/played.nrp"
    [[ $T/warm.snap.gz -nt $T/warm.snap ]] || gzip -1 -c "$T/warm.snap" > "$T/warm.snap.gz"
    node "$W/robo/pack-reads.js" "$T/reads-reads.json" "$T/warm.snap" "$T/warm.files"
    CLASSPATH_FILE=$T/classpath.txt timeout "${LIMIT:-400}" node "$SURFACE/chrome.js" "$SITE" "$T" played > "$T/played.txt" 2> "$T/played.err" || true
    grep -hE 'touch (began|moved|ended)|sound loaded|sound playing|\[audio\]|egl: ' "$T/played.err" | grep -v LogMessage | tail -n 20
    python3 - "$T/played.err" <<'PY'
import re, sys
t = open(sys.argv[1], errors="replace").read()
touches = re.findall(r"\] touch (began|moved|ended) \[(.*?)\]", t)
audio = [l for l in t.splitlines() if "[audio] running" in l]
played = [int(m) for m in re.findall(r"\[audio\] running.*?, ([0-9]+) frames played", "\n".join(audio))]
rate = int((re.findall(r"running ([0-9]+) Hz", "\n".join(audio)) or ["0"])[-1])
peak = max((float(m) for m in re.findall(r"peak ([0-9.]+)", "\n".join(audio))), default=0)
under = int((re.findall(r"([0-9]+) underruns", "\n".join(audio)) or ["-1"])[-1])
# from the second report on, the page played as much as the time that passed, at 2% (a report every 5 s)
paced = len(played) >= 6 and abs((played[-1] - played[1]) - 5 * rate * (len(played) - 2)) < 0.02 * 5 * rate * (len(played) - 2)
steps = [b - a for a, b in zip(played, played[1:])]
ok_touch = [k for k, _ in touches][:3] == ["began", "moved", "ended"]
ok_sound = "sound loaded: true" in t and paced and 0.2 < peak < 0.5 and 0 <= under <= 3
print("touch:", "ok" if ok_touch else "FAIL", touches[:3])
print("sound:", "ok" if ok_sound else "FAIL", audio[-1:], "frames each 5 s:", steps[-4:], "peak", peak, "underruns", under)
sys.exit(0 if ok_touch and ok_sound else 1)
PY
    ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
