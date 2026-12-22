# Frame benchmark (step 0 of the browser lagoon at 30 FPS)

`MOTU_BENCH=<out.jsonl>` makes the Linux lagoon host play fixed scenarios instead of serving
(`swift/linux-renderer/Sources/MotuRenderer/Bench.swift`). Each frame is stepped at 30 FPS with
`renderFrame(at:)`, and every frame's phases are written as a JSON line. The engine's own phases come
from OpenSwiftUI's frame tracer: input, update and displayList (the snapshot built). Beside them:
encode (the flat binary display list) and raster (the frame drawn whole on the CPU).
`MOTU_BENCH_RECORD=<dir>` also writes each frame's binary display list, for the drawing spike.

    cd examples/ios-samples/motu/linux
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

Raw lines: `2026-12-22-spike-laptop.jsonl`.
