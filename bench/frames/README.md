# Frame benchmark (step 0 of the browser lagoon at 30 FPS)

`MOTU_BENCH=<out.jsonl>` makes the Linux lagoon host play fixed scenarios instead of serving
(`swift/linux-renderer/Sources/MotuRenderer/Bench.swift`). Each frame is stepped at 30 FPS with
`renderFrame(at:)`, and every frame's phases are written as a JSON line. The engine's own phases come
from OpenSwiftUI's frame tracer: input, update and displayList (the snapshot built). Beside them:
encode (the flat binary display list) and raster (the frame drawn whole on the CPU).
`MOTU_BENCH_RECORD=<dir>` also writes each frame's binary display list, for the drawing spike.

    cd swift/linux-renderer/examples/ios-samples/motu/linux
    MOTU_OPENSWIFTUI=<engine checkout, branch linux/wasm-bench> MOTU_LINUX_CONFIG=release \
    MOTU_BENCH=/tmp/bench.jsonl ./run-renderer.sh

## 2026-12-22, Linux native, the user's laptop (12 threads, release, raster backend, no Skia)

Engine is input + update + displayList, in ms. The budget for these phases together is 17 ms (10 ms
graph update and layout, plus 4 ms display-list build and hand-off, plus 3 ms input), before
WebAssembly's overhead.

| Scenario | Items | Engine p50 | Engine p95 | Engine max | Raster p50 (CPU, whole frame, 3x) |
| --- | --- | --- | --- | --- | --- |
| scroll (150-row feed, 4 flings) | 900 | 17 | 23 | 26 | 231 |
| push-pop | 61 | 0.5 | 0.9 | 2.4 | 359 |
| springs (12 shapes) | 24 | 0.2 | 0.2 | 2.4 | 313 |
| Game2048 | 17 | 1.1 | 2.4 | 24 | 452 |
| HelloWorld | 2 | 0.1 | 0.2 | 0.2 | 127 |
| TimingCurves | 32 | 2.6 | 3.2 | 6.2 | 347 |
| Wiggles | 58–95 | 1.4 | 16 | 3369 | 722 |

Raw lines: `2026-12-22-linux-native.jsonl`.

## Drawing spike (`spike/`)

`spike/serve.mjs <frames-dir> <results.jsonl>` serves `spike/index.html`, cross-origin isolated. The
page replays each scenario's recorded binary display lists in a worker on an `OffscreenCanvas` at
30 FPS, drawn three ways:

- `webgl`: CanvasKit 0.42 on WebGL.
- `sw`: CanvasKit's CPU raster in WebAssembly.
- `canvas2d`: the browser's Canvas 2D.

Each run's per-frame timings are posted back to the server. `cpu` is the worker's time to decode the
frame and issue its drawing. `interval` is the time between frames: a frame is counted as dropped when
the interval exceeds 1.5 frames, which is where a GPU that cannot keep up shows. Images are drawn as
grey placeholders, and text in one weight.

URL options: `modes`, `scenarios`, `dpr` (`device`, or a number), `passes`, `textcache=0`, `cull=1`.
On a phone: `adb reverse tcp:8920 tcp:8920`, then open `http://localhost:8920/?auto` in Chrome.

### 2026-12-22, laptop: Chrome 158, Intel UHD 630 (ANGLE, Mesa), devicePixelRatio 1

Worker cpu p95 in ms, over the second pass (caches warm). Dropped frames are counted over 90–180 frames.

| Scenario | webgl @1 | webgl @3 | sw @1 | sw @3 | canvas2d @3 |
| --- | --- | --- | --- | --- | --- |
| scroll (900 items) | 19.2 | 21.3 | 18.6 | 26.5 | 17.3 |
| push-pop | 9.5 | 6.5 | 16.6 | 16.9 | 2.1 |
| springs (12 blurred shadows) | 2.7 | 2.6 | 12.6 | 39.3 | 1.1, **118 dropped** |
| Game2048 | 6.2 | 8.6 | 18.0 | 24.1 | 0.9 |
| TimingCurves | 5.2 | 5.2 | 22.7 | 68.3, **all dropped** | 1.1 |
| Wiggles | 16.8 | 18.2 | 24.3 | 164.9, 16 dropped | 4.0 |

- `webgl` dropped no frames in any scenario, at either scale. Its cost is the worker issuing drawing
  calls through CanvasKit, and it barely changes with scale.
- `sw` is fine at 1x and fails at 3x.
- `canvas2d` issues calls the cheapest, but its GPU work is hidden from the worker. Blurred shadows
  (`ctx.filter`) drop nearly every frame at 3x. Effects make it unpredictable.
- Caching shaped text (`TextBlob`) changed nothing. Skipping items wholly off screen (`cull=1`) halves
  the scroll: webgl p95 21.3 → 10.6 ms at 3x. The engine draws all 150 rows each frame, so culling
  belongs in the engine, where it saves the engine's 23 ms too.

Raw lines for the laptop and the phone: `2026-12-22-spike-laptop-and-phone.jsonl` (each line has the user agent).

### 2026-12-22, phone: Redmi Note 13 Pro 5G (Snapdragon 7s Gen 2, Adreno 710), Android 14, Chrome 159, devicePixelRatio 3

Device scale and 3x are the same here. The phone was not overheating (thermal status 0; battery 35 → 36.5 °C).

| Scenario | webgl | sw | canvas2d |
| --- | --- | --- | --- |
| scroll | 113.8, 46 dropped (first run); 16.6, 0 dropped (again); **6.1, 0 dropped, culled** | 41.5, 1 dropped | 12.9 |
| push-pop | 3.7 | 18.4 | 1.8 |
| springs | 2.0 | 24.8 | 0.7, **all dropped** |
| Game2048 | 7.4 | 42.3 | 0.8 |
| TimingCurves | 4.1 | 91.2, **all dropped** | 1.4 (interval p95 43) |
| Wiggles | 15.7 | 293.2, 63 dropped | 3.5 |

These are worker cpu p95 in ms, over the second and later passes.

- **Verdict: the interactive path is CanvasKit on WebGL.** On the phone it holds 30 FPS in every
  scenario at 3x. The CPU raster cannot, and Canvas 2D drops every frame on blurred shadows.
- The first run of the uncut scroll dropped a quarter of its frames, with draws of 70–130 ms; two
  later runs had none. Treat the scroll without culling as fragile on the phone.
- Culling makes the scroll 6.1 ms p95, inside the render budget (8 ms). Wiggles is the remaining case
  over budget, at 15.7 ms.

## 2026-12-22, engine culling (`MOTU_BENCH_CULL=1`, OpenSwiftUI `linux/wasm-bench` 925d75e5)

The same laptop, back to back, measured with culling off and then on. Engine = input + update +
displayList, in ms. With culling, the engine leaves out drawings that cannot show
(`_HeadlessRenderer.cullsToBounds`).

| Scenario | Items off → on | Engine p95 off → on | Bytes p50 off → on |
| --- | --- | --- | --- |
| scroll | 900 → 72 | 20.5 → **3.4** | 408,559 → 31,941 |
| push-pop | 61 → 46 | 0.9 → 0.9 | 12,141 → 9,336 |
| Wiggles | 58 → 51 | 16.8 → **8.3** | 25,810 → 23,107 |
| others | unchanged | unchanged | unchanged |

Every scenario's engine p95 is now under the 17 ms engine budget natively. The scroll culled also
draws in 6.1 ms p95 on the phone (spike above). What remains is Wiggles' one 3.3 s frame, on both
runs, which is the next thing to look at.

## 2026-12-22, the engine in WebAssembly (OpenSwiftUI `HeadlessWasmBench`, culled)

One executable (`Sources/HeadlessWasmBench` in the fork, branch `linux/wasm-bench`) built natively and
for wasm32-wasi in release. It runs the scroll, push-pop and springs scenarios back to back at 30 FPS
on the renderer's clock, culled. `spike/engine.html` runs the module in a Chrome worker through
browser_wasi_shim (`ENGINE_WASM=<module> node spike/serve.mjs …`). Engine + encode, ms, second pass
(warm):

| Scenario | Native p95 | Node 24 p95 | Chrome 158 (laptop) p95 | First frame: native / Node / Chrome |
| --- | --- | --- | --- | --- |
| scroll | 3.22 | 4.86 | 4.42 | 8.3 s / 10.3 s / 0.7 s |
| push-pop | 0.61 | 0.82 | 1.51 | 55 / 76 / 56 ms |
| springs | 0.18 | 0.28 | 1.16 | 2 / 3 / 3 ms |

- WebAssembly costs about **1.5× native** in the warm frames. Every frame of every scenario is far
  inside the 17 ms engine budget. On the first pass, 2 of 180 scroll frames in Chrome go over it
  (max 24 ms), while the engine compiles in the browser.
- The release module is 144 MB unstripped and compiles in 0.4 s in Chrome on the laptop.
- The scroll's first frame (building a 150-row list) took 8–10 s natively and under Node, and 0.7–1.4 s
  in Chrome. **Found and fixed**: 88% of it was the engine copying the process's environment for each text
  measured, to look the font up (`PlatformFontFace`, fixed on `linux/wasm`). Natively the first frame is
  now **0.25 s** (0.21 s on the second pass), push-pop's 65 ms, springs' 3.4 ms; later frames are as they
  were (scroll p95 2.8 ms). The WebAssembly columns above are from before the fix.
- Not measured yet: the phone.

Raw: `engine/2026-12-22-native.jsonl`, `engine/2026-12-22-node.jsonl`, `engine/2026-12-22-chrome-laptop.json`.

## 2026-12-23, the published apps in Chrome on the laptop: profiled, then optimised

`apps/profile.mjs` drives the apps of `examples/ios-apps/motu` and times engine and painter apart; the same
scenarios again under the CPU profiler of both workers say where the time goes. Old and new build alternated,
two runs each, ms (the range is the two runs):

| Scenario | Engine p50 | Frame p50 | Frame p95 | Frames over 33 ms |
| --- | --- | --- | --- | --- |
| Wiggles scroll | 4.8–5.0 → 3.1–3.5 | 11.8–12.7 → 9.9–10.9 | 23.1–26.0 → 19.2–20.0 | 4–5 → 1–3 |
| Wiggles push | 12.2–12.4 → 9.6–10.1 | 19.0–19.4 → 16.1–16.7 | 45.1–47.7 → 27.7–40.9 | 8 → 5–7 |
| 2048 swipes | 3.9–4.4 → 1.5–1.7 | 8.2–9.0 → 5.7–6.1 | 22.0–24.3 → 11.3–15.1 | 2–4 → 3–4 |
| TimingCurves play | 8.7–8.9 → 6.1–6.7 | 10.6–10.7 → 8.2–8.6 | 15.3–17.9 → 14.9–18.5 | 2–3 → 2 |

- The longest frame, the first push of a detail screen: 325–328 ms → 230–236 ms. Later pushes: 134–149 → 62–81.
- What changed: outlines kept between frames and their numbers written directly, unchanged text recognised by
  its object, a shape's bounds measured once (the engine); a lift answered without reading the whole screen's
  text, replies written directly (the lagoon); words drawn together, rectangular clips, shapes and pictures
  prepared before the app opens (the painter).
- That preparation costs: a local open takes about 1.45 s, 1.25 s before.
- The pictures: 109 recorded frames drawn by both painters are identical (`apps/same-pictures.mjs`); at rest
  the old and new builds differ by at most 16 pixels a screen, by 2 of 255 at most.
- What remains: of the first push's engine time, about a third is Swift looking up type conformances for the
  first time (Compute asks whether each new type is Equatable); 2048 still has paint frames of 30–47 ms.
- Not measured: the phone.

Raw: `apps/2026-12-23-laptop/`.

### The same day, a second round: the first push, 2048's paint spikes, the download

Against the round above, alternated, two runs each, ms:

| | Before | After |
| --- | --- | --- |
| Wiggles, first push of a detail screen: longest frame | 234–254 | 152–162 |
| of which the engine's requests | 176–189 | 111–132 |
| 2048: longest paint | 31–68 | 19–20 |
| TimingCurves: longest frame | 80–103 | 54–67 |
| Download: engine / painter / files, MB | 21.2 / 2.6 / 8.3 | 7.7 / 2.3 / 6.9 |

Typical frames did not change beyond the noise (Wiggles push p50 16.3–16.6 → 15.1–15.9), nor did a local open (1.3–1.4 s).

- **The first push**: Compute asked Swift whether each new type is Equatable, about 1 ms each to hear no. It now
  knows (the fork's `Docs/Wasm.md`); the four apps' 1,650 types were checked against Swift's own answers.
  The asset catalogs are walked once, not once a name (30 ms of it).
- **2048**: Skia builds a program for each new kind of drawing, 15–40 ms in the middle of a move. The frames
  that make it do so are recorded (`packages/ios-wasm/record-warm.mjs`, 14 frames, 56 kB) and drawn unseen while
  the engine loads. Record them again when the apps' looks change.
- **The download**: ICU's data for English only (`--locales`), binaryen's `-O2` and no function names, brotli
  at 11, and no HEIC photo (nothing reads it).
- The pictures: the screens at rest are identical; of 775 million pixels in motion 181 differ, by 1 of 255.
- What remains of the first push is the engine building the screen itself, spread over many small costs.

Raw: `apps/2026-12-23-laptop/before-after-2.txt`, `first-push/`.

### The same day, on a phone: the second round against the first

Samsung Galaxy S21 (SM-G991U1, Snapdragon 888), Android 15, Chrome 159, over USB. **Its heat limit caps the fast
cores** (hardware 2.42 and 2.84 GHz): 1.9 GHz during the push runs, 1.56 GHz during the others. So the change
is what counts here, not the times. Builds run old, new, new, old; mean of two runs each, ms:

| Scenario | Frame p50 | Frame p95 | Longest frame | Longest paint | Frames over 33 ms |
| --- | --- | --- | --- | --- | --- |
| Wiggles push | 41 → 33 (−20%) | 132 → 92 (−30%) | 326 → 203 (−38%) | 73 → 29 (−60%) | 69% → 48% |
| Wiggles scroll | 22.6 → 21.8 (noise) | 46 → 39 (−15%) | 157 → 102 (−35%) | 40 → 26 (−34%) | 18% → 12% |
| 2048 swipes | 13.4 → 13.1 (noise) | 22.6 → 20.9 (−8%) | 96 → 70 (−27%) | 30 → 15 (−51%) | 2.1% → 1.6% |
| TimingCurves play | 23.6 → 19.8 (−16%) | 37 → 31 (−18%) | 204 → 98 (−52%) | 26 → 14 (−48%) | 8% → 4% |

- The cap fell from 1.9 to 1.56 GHz during the first four scroll runs: they are in the raw file (runs 1 and 2),
  not in the table, which has the four made again under the steady cap (3 and 4).
- Where the painter's time goes in a scroll: **31% is clipping** to rounded shapes, whose path moves with every
  frame and is read again each time. The engine's is spread out; handling the finger is 17% of it.
- The published page opened in 5.8 s on this phone (Wiggles, first), then 2.8–3.4 s for the other apps.
- At this phone's 360-point width the "Female" label of Wiggles wraps.

Raw: `apps/2026-12-23-phone/`.

### The same day, a third round: rounded clips, the frames of a push

On the laptop, alternated, ms:

| | Before | After |
| --- | --- | --- |
| Wiggles scroll: painting, p50 (2 runs each) | 5.7–6.0 | 4.7–4.9 |
| Wiggles push and pop: the engine, p50 (3 runs each) | 9.1–10.1 | 5.9–6.8 |
| Wiggles push and pop: whole frame, p50 | 14.0–14.7 | 10.8–12.3 |
| Wiggles push and pop: frames over 16 ms | 37–41 of 110–114 | 34–48 of 217–233 |
| Wiggles push and pop: longest frame | 171–184 | 192–245 |

There are twice the frames because the build before lost about half the taps: its pop, or its next push, drew one
frame and nothing moved. All six move now.

- **Rounded clips**: a shape that moves is a new path every frame, and it went through Skia's SVG reader. The
  painter now builds it from its numbers. Moving one kept path instead was tried and rejected: Skia smooths its
  edges differently (up to 65 of 255 on an avatar's rim).
- **A push**: the slide's position went down both screens through the environment, so every text and view on
  them was asked again each frame. Only what moves reads it now (the fork's `NavigationStack.swift`).
- The pictures: 16 pixels of 901 million differ by 1 of 255 (the painter); the engine's 125 frames of two
  pushes, a pop, a back swipe let go early and one completed were byte for byte the same when the change was made,
  before the engine took the bar's cross-fade.
- **Symbols**: the table had grown from 11 to over a thousand, decoded whole (1.1 MB) at the first symbol: 100 ms in
  the first push. The engine decodes only the symbols it draws now.
- Tried, no gain: Swift without its exclusivity checks.
- What remains of a push is its first frame, the new screen being built.

On the phone, the build published before against this one, both optimised, alternated. Its fast cores fell from 1.9
to 1.56 GHz in the first minute, so what counts is the ratio within a pair:

| | Pairs | After / before |
| --- | --- | --- |
| Wiggles push and pop: whole frame, p50 | 3 | 0.66, 0.59, 0.75 |
| Wiggles push and pop: the engine, p50 | 3 | 0.56, 0.50, 0.65 |
| Wiggles push and pop: longest frame | 3 | 1.08, 0.95, 1.12 |
| Wiggles scroll: whole frame, p50 | 2 | 0.98, 1.02 |

A push's typical frame is 23 to 30 ms there (35 to 41 before), its first one still 226 to 258.
