# iOS apps in the viewer's browser

The sample apps of [`../ios-samples`](../ios-samples) (Wiggles, 2048, TimingCurves, HelloWorld) as a published
lagoon with no renderer process and no recording: each app's own Swift, compiled ahead of time to WebAssembly
with OpenSwiftUI, runs in the page.

```sh
MOTU_OPENSWIFTUI=<the fork, linux/wasm> MOTU_INTER=<InterVariable.ttf> PYTHON=<python3 with fonttools> motu/publish.sh
```

- The module: `../ios-samples/motu/linux`, the package the Linux renderer is built from, with `MOTU_WASM=1`
  (`swift/linux-renderer/build-wasm.sh`, on the fork's `Scripts/build_wasm.sh`).
- The page around it: `packages/ios-wasm` (`lagoon/`, packed by `stage.mjs`).
- `STAGE_ONLY=1 motu/publish.sh`, then `node packages/ios-wasm/stage.mjs --serve examples/ios-apps/motu/.web`,
  runs one app on a page of its own: `?app=Game2048.Game`.

On a small screen the app is laid out at the size the page has for it, as an iPhone with a home button; on a
larger one it is the iPhone 16 Pro of the oracle.

Not here yet: HEIC pictures (one owner's photo in Wiggles), Wiggles' own font
(commercial: Inter stands in), and the lab's probe islands (the Linux renderer has them).

Sudoku and Scrumdinger (`../ios-sudoku`, `../ios-scrumdinger`) are not here: their main screens do not compile
against the engine yet (their `motu/linux/excluded.json`).

## 2026-12-22, the laptop, Chrome, devicePixelRatio 1

Milliseconds of work a frame (engine and drawing), and between frames, while a script drives each app:

| | work p50 | work p95 | worst | interval p50 | interval p95 |
| --- | --- | --- | --- | --- | --- |
| Wiggles, scroll | 12.6 | 20.1 | 83 | 16.7 | 33.4 |
| Wiggles, push and pop | 20.1 | 53.8 | 345 | 20.3 | 54.1 |
| 2048, swipes | 7.8 | 13.2 | 50 | 16.7 | 16.8 |
| TimingCurves, play | 10.6 | 20.1 | 83 | 16.7 | 21.0 |

A Linux build was running at the time. On a phone: `bench/frames/README.md`. 17 MB to download (32 before 2026-12-23).
