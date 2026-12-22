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
