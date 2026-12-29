# WjASM, for Android

[WjASM](https://github.com/Scorbutics/WjASM) is OpenJDK in WebAssembly that starts from a snapshot. It is
only the JVM: everything that makes it run motu's Android renderer is here.

| Path | What |
| :-- | :-- |
| `../aosp-wasm/` | AOSP's graphics natives (hwui, Skia, minikin, SQLite). `build.py --jvm` builds them for WjASM: threads, Emscripten's own exceptions, Android's SQLite |
| `link/` | `side.sh`: those natives as their own wasm module, `libandroid_runtime.so`. `link.sh`: `java.wasm` through WjASM's `build.sh` (`SHIMS`, `EXTRA_LINK`), loading that module (`ANDROID_SO`; `android_onload_side.c` opens it at start and makes it the library `android_runtime`), or, without `ANDROID_SO`, with the natives linked in (`android_onload.c`) |
| `robo/` | Robolectric with motu's renderer on WjASM: `run-node.sh` (run, snapshot, restore; `nrp-node.js`, its plugin of WjASM's Node runner), its patches (`build-patches.sh`, `build-direct.sh`, `build-page.sh`), the recorded tours (`*.nrp`), `pack-reads.js`; `lagoon.sh`, which rebuilds an app's lagoon with all of them, and `engine-from-lagoon.js` |
| `stage-web.js` | A lagoon's build as one directory, for `motu lagoon publish --native-web` |
| `bench/`, `aot-lists/` | Benches of the example apps, and the hot lists of the ahead-of-time stopgap |
| `bench/gl-check.js` | Fails unless a lagoon's live view draws on the GPU: run it on every build before publishing (the CPU fallback shows the same screen) |
| `page/` | motu's protocol on WjASM's page, as its plugin (`&plugin=`): `motu.js` answers the lagoon (`&bridge`) or plays a script (`&script`); `frames-device.js` is `/dev/motu-frames` and `/dev/motu-gl` |
| `wjasm.js`, `app.js`, `env.sh` | Where WjASM is, and the app (`APP`, `CLASSPATH_FILE`, `WEBN`, `JVM_MOUNTS`: the environment, then `local.env` here, not committed) |

Every script finds WjASM through `WJASM` (default `~/dev/WjASM`); its build outputs (`build/`, `out/`) stay
there, and the commands below run from its root, with `M` this folder:

```sh
export WJASM=~/dev/WjASM M=<motu>/packages/android-browser/wjasm; cd $WJASM
```

An engine with Android's natives (WjASM built once, `./build.sh host`, `configure`):

AOSP's natives are Apache-2.0 and HotSpot is GPL-2.0-only, so they are a module of their own, loaded
the way a JVM loads a JNI library (`--side` builds them position-independent):

```sh
python3 -I <motu>/packages/android-browser/aosp-wasm/build.py <aosp checkout> build/aosp-native-side --jvm --side && ninja -C build/aosp-native-side
python3 -I <motu>/packages/android-browser/aosp-wasm/build.py <aosp checkout> build/aosp-native-gl-side --jvm --gl --side && ninja -C build/aosp-native-gl-side
AOSP_SIDE=$PWD/build/aosp-native-side AOSP_GL_SIDE=$PWD/build/aosp-native-gl-side $M/link/side.sh   # -> build/aosp-native-side/libandroid_runtime.so
SNAP=1 ANDROID_SO=$PWD/build/aosp-native-side/libandroid_runtime.so AOSP_GL=1 AOSP_GL_LDFLAGS=-sFULL_ES2=1 $M/link/link.sh make static-jdk-image
./package.sh snap-android java.desktop                                          # -> out/snap-android
cp build/aosp-native-side/libandroid_runtime.so out/snap-android/ && (cd out/snap-android && sha256sum libandroid_runtime.so >> SHA256SUMS)
bash $M/robo/build-patches.sh                                                   # the loader, first on the class path
```

`run-node.sh` loads the module the site holds (`MOTU_ANDROID_RUNTIME`). A snapshot keeps it in memory, so
a restore, in Node or in the page, never reads the file again; the page compiles it before the restored
program starts, since Chrome compiles nothing over 8 MB on its main thread. `link.sh` fails the link if
`java.wasm` imports anything the module defines.

The natives linked into `java.wasm` instead (`AOSP_LIBS=…/aosp-native AOSP_GL=…/aosp-native-gl`, both built
without `--side`, and no `ANDROID_SO`) still work, but such a `java.wasm` combines Apache-2.0 code with
GPL-2.0-only HotSpot in one binary: see WjASM's LICENSES.md before publishing one.

## Rebuild an app's lagoon

After a change to the renderer (`packages/android`) or to the app, the in-browser lagoon needs a new
snapshot: the old one holds the old code. One command takes it, from the steps the app declares in
`motu/android/lagoon.tour`:

```sh
git clone https://github.com/Scorbutics/WjASM ~/dev/WjASM && (cd ~/dev/WjASM && ./setup.sh run)   # once
export WJASM=~/dev/WjASM ANDROID_HOME=<sdk>
APP=<motu>/examples/android-legacy <motu>/packages/android-browser/wjasm/robo/lagoon.sh
cd <motu>/examples/android-legacy/motu && motu lagoon publish --remote <host>
```

It compiles the app, stages the fonts and ICU data, builds the patches, warms the JVM on the tour, takes
the snapshot, replays it to know what a page reads, and leaves the build where `motu lagoon publish` looks.
It publishes nothing: publish to a host of your own first (`node packages/host/src/cli.mjs --port 8830`,
`MOTU_HOST_TOKEN` set to the same value for both), use the app there, and run `bench/gl-check.js` on it.

- **The engine.** `out/snap-android` in WjASM: built as above, or taken back from a lagoon published with it,
  `ENGINE_FROM=https://<host>/<owner>/<repo>/latest/<slug>` (checked against that lagoon's SHA256SUMS).
- **The tour.** What a person does with the app, a step a line (`robo/tour.js` lists them). The more of the app
  it uses, the less a page waits for later. After its `snapshot` line comes a longer session, whose files the
  page fetches in the background. A step the app refuses (a label that changed) stops the rebuild.
  TURN THE PHONE in it, both ways (`turn 795x412`): a tour that never did left WishApp's first turn at 31 s,
  its code read file by file, against 2 s for the next. It may start from a tour recorded in the page (`recording`).
- **Node 24.** On Node 22 the tour is killed for memory, at 12 GB.
- **Not under `/tmp`.** The snapshot keeps the JVM's `/tmp`, and with it any checkout mounted there.
- **The host's cap.** A host over its bytes per repo deletes, as soon as the new build is published, every
  build that neither `latest` nor a branch serves any more: the build you replace is not a way back.

What the script does, step by step, and why, is the rest of this page.

## A lagoon on it

`snap/web/index.html?mode=restore&…&bridge` answers a lagoon the way motu's in-browser renderer does
(`@motujs/native-islands`, FrameSocket). Point the lagoon at it with `VITE_MOTU_NATIVE_URL` at build
time, or with `window.__MOTU_NATIVE_URL__`.

In Chrome the page isolates itself (`Document-Isolation-Policy`), so its threads get
SharedArrayBuffer inside a lagoon that is not cross-origin isolated. Other browsers need the lagoon
page itself to send COOP and COEP.

A lagoon wants a snapshot warmed on what the lagoon itself asks: its app screen sends
`launch fresh`, which a snapshot that only mounted one island answers cold (18 s in Chrome).
`robo/warm-lagoon.nrp` is android-hello's lagoon recorded (launch, then People, Balances and Add
expense, each with Back), ending in `!snapshot`. With it, launch takes 6.8 s and the first People tap
3.2 s, down from 17.9 s and 6.9 s, on a loaded machine. Every screen then renders as on a phone.

That recording never scrolls, and launches the app once. `robo/warm-gestures.js` adds what any page does
(drags up and down, a fling, a second fresh launch over the running app) to any recorded tour, so those
classes are loaded and their code compiled in the snapshot. On a laptop, the first drag's first picture
goes from about 780 to about 50 ms; the page is ready 0.2 s later.

```sh
# the JIT (AOT off), motu's page transport (PAGE=1, robo/build-page.sh first), and the engine above
export EXTRA_PROPS="-Djit=true -Daot.off=true" DIRECT=1 NATIVE=1 PAGE=1
# the tour with gestures; take the snapshot (about 2 min), then pack the host files a replay reads
node $M/robo/warm-gestures.js $M/robo/warm-lagoon.nrp > build/warm-lagoon-gestures.nrp
bash $M/robo/run-node.sh snapshot out/snap-android build/warm-lagoon-gestures.nrp $PWD/out/aot/snaps/lagoon.snap
grep -v '^!snapshot' build/warm-lagoon-gestures.nrp > out/aot/lagoon-replay.nrp; echo '{"type":"shutdown","seq":999999}' >> out/aot/lagoon-replay.nrp
JVM_READS=$PWD/out/aot/lagoon-reads.json bash $M/robo/run-node.sh restore out/snap-android out/aot/lagoon-replay.nrp $PWD/out/aot/snaps/lagoon.snap
node $M/robo/pack-reads.js out/aot/lagoon-reads.json out/aot/snaps/lagoon.snap out/aot/lagoon.files

# serve it, and build the lagoon against it (from the app's motu folder)
SERVE_ALSO=/motu=$M/page node snap/web/serve.js &
VITE_MOTU_NATIVE_URL='http://127.0.0.1:8870/snap/web/index.html?mode=restore&site=../../out/snap-android&snap=../../out/aot/snaps/lagoon.snap&files=../../out/aot/lagoon.files&plugin=/motu/motu.js&bridge' \
  motu lagoon serve --port 8851 --no-renderer
```

android-hello's snapshot is about 325 MB stored and 74 MB with brotli; the legacy example's, 455 MB.
To publish it with the lagoon, stage it as one directory and hand that to motu. motu reads it as a
`native-web-tree/1` build (`packages/cli/src/lib/native-web.mjs`). `build/lagoon-web` is where the examples'
`lagoon.config.json` (`native.web`) looks, so a plain publish carries it, beside the server renderer when one is
declared: ONE lagoon per app, whose viewer picks where it runs. Not a second slug for the WASM build.

```sh
node $M/stage-web.js $APP/motu/android/build/lagoon-web out/aot/snaps/lagoon.snap out/aot/lagoon.files
motu lagoon publish --remote <host>   # from the app's motu folder
```

What an app does for the first time after the snapshot reads its code file by file while the page waits: a first
tap on a text field, a menu. So the tour should use the app as a person would, and what is left comes in the
background once the app runs:

```sh
# steps (tap, text, back, …: robo/tour.js) added before the tour's last launch; then the snapshot and replay above
node $M/robo/tour.js warm.nrp steps.txt > longer.nrp
# AHEAD: what longer sessions read (JVM_READS), in parts of 1 MB beside the pack
AHEAD=out/aot/more-reads.json node $M/stage-web.js $APP/motu/android/build/lagoon-web out/aot/snaps/lagoon.snap out/aot/lagoon.files
```

`window.__spike.info.missFetches` in the renderer's page counts what still made it wait: 0 is the aim.

An app whose motu project is not inside its Gradle root (`motuHome` in motu.gradle) names it: `MOTU_HOME`,
its `motu/android` folder, for these scripts and for `stage.mjs`.

The staged directory holds:
- the page, the runtime, the snapshot and its pack, at the paths the page uses;
- `host.json`, which answers ahead what the page asked `/host-mounts` and `/host-stat/` for;
- `motu-web.json`, which tells motu which page is the renderer, which files go brotli-compressed, and
  which page needs its own isolation.

The snapshot is staged in parts of 16 MiB (`SNAP_PART`), each with its brotli copy, which a browser
keeps in its cache; the host keeps each file of 1 MB or more at an address of its own, shared by every
lagoon that has the same file. A first visit of android-hello's public lagoon downloads about 107 MB,
a second lagoon on the same engine about 71 MB, and a second visit nothing.

`host.json` and the snapshot name host paths of the machine that took it: the mounts and the
classpath directories.

Take the lagoon's snapshot with `PAGE=1` (with `DIRECT=1 NATIVE=1`; build `robo/build-page.sh` first).
It runs motu's page transport, as CheerpJ's page does: frames leave the JVM raw through
`/dev/motu-frames`, and the page encodes the PNGs with the browser's own encoder. The stdio transport
encodes, hashes and base64s every frame in Java and prints it on stdout: about 350 ms a frame. Page
transport: 40–80 ms (22 ms in the renderer).

The staged build links every host file the snapshot may read under `host/`. The page reads a 4 KB
page its pack lacks from there by byte range, for a tap on something the replay never touched.

A motu page that says so (`motuNrpBitmaps`, motu's FrameSocket once the page is ready) gets each
picture as an `ImageBitmap` moved to it beside the answer, not as a PNG: nothing to encode here and
decode there. A page that does not say so keeps getting PNGs.

On the GPU (docs/gl.md), a page that also says `motuNrpPictures` gets a tick's answer as soon as the
JVM has made the frame (`frame: "follows"`), and its picture after it, alone, once the render thread
has drawn it (`{ motuNrpPicture: { seq, width, height }, motuNrpBitmap }`, in order). The page sends
the next request meanwhile: the JVM's thread makes frame N+1 while the render thread draws frame N.

A release or state answer took 0.9 s, most of it motu's renderer reading the app's composition
through Compose's tooling tree (`asTree()`), which parses every group's source information on every
request. It now names the groups it needs and parses each call site once: 0.1 s, same answers
(`robo/lagoon-session.nrp` replayed in Node).

### A site compiled for one app (a stopgap)

Superseded by the JIT (WjASM's `docs/jit.md`): code compiled while the snapshot's tour
runs, kept in the snapshot, one `java.wasm` for every app. The lagoon runs on it. What follows is kept
for comparison:

The base hot list holds what every app runs: the JDK, Robolectric, Compose and motu's renderer. An
app's own methods run interpreted unless its session is profiled into the list.
`bench/app-site.sh` does that from the two recordings a lagoon has anyway: the tour its snapshot is
taken on, and a session recorded from its page.

```sh
$M/bench/app-site.sh hello $M/robo/warm-lagoon.nrp $M/robo/lagoon-session.nrp   # -> out/snap-hello
```

It profiles both on the base site, keeps the methods covering 95% (`SHARE`) of the session's
interpreted work beyond the tour, appends them to the base list, compiles them and builds the site.
The build rewrites `deps/jdksrc`'s `cpu/zero`, which other builds share, so it refuses to start
while one runs.

