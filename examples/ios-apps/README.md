# iOS apps in the viewer's browser

Seven iOS apps as a published lagoon with no renderer process and no recording: each app's own Swift, compiled
ahead of time to WebAssembly with OpenSwiftUI, runs in the page. Four small ones and Skailer come from
[`ios-samples`](../../swift/linux-renderer/examples/ios-samples), in Outrigger (Wiggles, 2048, TimingCurves, HelloWorld); two larger ones, Expenso and Go Cycling, are
laid out by `swift/linux-renderer/oracle/apps/launch.mjs page` (`motu/apps.sh`: their commits and licences), third-party packages, Core Data
models and all. No app's source is changed, and none is stored here.

```sh
MOTU_OPENSWIFTUI=<the fork, linux/text> MOTU_INTER=<InterVariable.ttf> MOTU_EMOJI=<NotoColorEmoji.ttf> PYTHON=<python3 with fonttools> motu/publish.sh
```

- The module: `../../swift/linux-renderer/examples/ios-samples/motu/linux`, the package the Linux renderer is built from, with `MOTU_WASM=1`
  (`swift/linux-renderer/build-wasm.sh`, on the fork's `Scripts/build_wasm.sh`).
- The page around it: `packages/ios-wasm` (`lagoon/`, packed by `stage.mjs`).
- `STAGE_ONLY=1 motu/publish.sh`, then `node packages/ios-wasm/stage.mjs --serve examples/ios-apps/motu/.web`,
  runs one app on a page of its own: `?app=Game2048.Game`.

On a small screen the app is laid out at the size the page has for it, as an iPhone with a home button; on a
larger one it is the iPhone 16 Pro of the oracle.

What a real app misses in the browser: there is no network (every request fails as if offline), no camera and no
location, so Go Cycling has no map, and a ride recorded in it goes nowhere. Its rides are the two years its own screenshot tests generate, in memory. What an app stores lasts
as long as the page.

Not here yet: HEIC pictures (one owner's photo in Wiggles), Wiggles' own font
(commercial: Inter stands in), and the lab's probe islands (the Linux renderer has them).

Sudoku and Scrumdinger (`../../swift/linux-renderer/examples/ios-sudoku`, `../../swift/linux-renderer/examples/ios-scrumdinger`) are not here: their main screens do not compile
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
