# @motujs/ios-wasm (experimental)

motu's iOS renderer in a browser tab. OpenSwiftUI, the clean-room SwiftUI, is compiled to
wasm32-wasi; this package holds the platform layer around it. The Swift side is the
`HeadlessWasmBrowser` product on the fork's `linux/wasm` branch.

**Status:** correctness only. Nothing here has been timed: timing and GPU work happen on real
devices. The canvas path is a simple CPU one (Canvas 2D), and it is not tuned.

## Two pages

- `lagoon/`: what a **published lagoon** runs (`examples/ios-apps`). Whole apps, drawn by Skia (CanvasKit) on
  WebGL. The app worker sends each display list to the paint worker as a transferred buffer, and the picture
  goes to the lagoon as an `ImageBitmap`, so there is no SharedArrayBuffer and no cross-origin isolation.
  The module's C ABI is `motu_start`, `motu_request` and the frame buffer
  (`swift/linux-renderer/Sources/MotuRenderer/Browser`); the lagoon asks for each live frame (`tick`).
  `stage.mjs` packs it. `--catalog <Module>=<xcassets>` gives one app's pictures; `--bundle <Module>=<folder>` gives an
  app its whole main bundle (what it reads by name, and its own fonts), put at `/App.app` when it is the one launched.
  `--apart yes` keeps each app's files in a pack of its own, sent when that app is launched.
  `--model <name>=<model.onnx>` with `--onnxruntime <onnxruntime-web's dist>` brings a model the app's lagoon can ask, in the
  place of Core ML (Apple's systems only): Swift's side is the package `page-model/`, and `lagoon/model-worker.js` runs it with
  ONNX Runtime on a thread of its own, so the app's screen goes on. Nothing of it is downloaded before the first question.
- `page/`: the test page around the fork's `HeadlessWasmBrowser`, described below.

## How it fits together

```
page (main thread)                 app worker                         render worker
───────────────────                ──────────                         ─────────────
requestAnimationFrame ── tick ──▶  module: motu_live_frame(t)
pointer / keys ── pointer, key ─▶  motu_pointer / motu_key
lagoon ⇄ postMessage ── nrp ────▶  motu_request(NRP text)
                                   binary display list ──▶ SharedArrayBuffer ──▶ decode, draw
                                                          (seqlock + Atomics)     on OffscreenCanvas
```

- **Run loop.** It runs on a single thread. The module is a WASI *reactor*: it doesn't own a main
  loop. The page's `requestAnimationFrame` posts a `tick` with the page time. The module draws
  only when it wants a frame: when an animation is running or a change hasn't been drawn yet
  (`motu_next_frame_in`). Work that the engine would hand to Dispatch or a run loop goes into a
  queue (`WASIMainQueue`), and each tick drains it.
- **Input.** Pointer events, in points, go to the headless renderer's touch path, which drives
  gestures and buttons. The keyboard works like Full Keyboard Access: Tab and Shift-Tab move
  between the actionable accessibility elements, and Space and Enter press the focused one.
  Focused text input and `onKeyPress` are not there yet, because the headless host has no
  first responder.
- **Frames.** The app worker writes each frame's binary display list into a SharedArrayBuffer.
  The format is OpenSwiftUI's `Docs/BinaryDisplayList.md`, and `page/display-list.js`
  decodes it. The render worker waits on the buffer and draws with Canvas 2D:
  - shapes: rects, rounded rects, ellipses, SVG paths with the even-odd rule;
  - colours and gradients (linear, radial, conic);
  - opacity, clips and shadows;
  - text, using the same font the engine measured with.

  Images are drawn as placeholders, since the asset's pixels are not decoded yet.
- **Cross-origin isolation.** SharedArrayBuffer requires COOP `same-origin` and COEP
  `require-corp` (see `serve.mjs`). A lagoon that frames the page must also be isolated and must
  allow it with `<iframe allow="cross-origin-isolated">`. Without isolation, the page refuses to
  start and says why.

## The lagoon's messages

`?bridge[&lagoon=<origin>]` uses the same postMessage set as the Android web lagoon
(`packages/android-browser`):

| From the lagoon | From the page |
| --- | --- |
| `{motuNrp: text}`: an NRP request with its `seq` | `{motuNrp: text}`: each reply, with the request's `seq` |
| | `{motuNrpReady: true}`, `{motuNrpCredit}`, `{motuNrpProgress: {step, at}}`, `{motuNrpFailed}` |

- A settled reply carries its frame as a PNG (`frame: 'png'`, `png`, `pngSha256`, `width`,
  `height`). It also carries the semantics nodes, with bounds in device pixels.
- Seeds go in `mount`'s `seed`, and state is set with `keys`.
- The island's declared outputs come back as NRP `event`s. That includes outputs from a tap on
  the canvas between requests.
- With `lagoon=<origin>`, the page answers only that origin. Without it, the page answers the
  origin of the first request.

## Running it

```sh
# in the OpenSwiftUI fork (branch linux/wasm)
Scripts/build_wasm.sh --product HeadlessWasmBrowser
# here
node serve.mjs              # http://127.0.0.1:8791/  (IOS_WASM_MODULE=… to point at another build)
node --test test/*.test.mjs # headless Chromium, through Playwright
```

URL parameters:
- `?target=<island>&seed.<key>=<JSON or text>` mounts one island on its own. The only island
  is `HeadlessWasmBrowser.CounterCard`: HeadlessWasmExample's view plus a button that counts taps
  and turns the rect from blue to orange.
- `?module=` and `?font=` point the page at another module or font.

## Known limits

- A debug build of the module is about 178 MB.
- The title's `.bold()` is drawn in the regular face. Only DejaVu Sans Regular is loaded, because
  it is the one font the engine measures with.
- Image pixels are not decoded.
- The engine's Double geometry is Float on wasm32. Positions match native to within 1 device
  pixel (see the fork's `Docs/Wasm.md`).
