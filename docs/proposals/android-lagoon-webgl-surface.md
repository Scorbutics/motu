# Android lagoon — a live WebGL surface (scope)

Status: scoped, not started (2026-12-14). Follows [android-lagoon-wasm-spike.md](android-lagoon-wasm-spike.md).

## The question

Today every frame is a settled state: Java asks Robolectric to draw, Skia rasterises on the CPU in wasm,
the pixels go to a `<canvas>`. Time moves only when a request moves it. That is right for evidence and
wrong for anything live: a ripple never finishes (open issue in the spike doc), and an animation cannot
play. The question this spike answers: **can the browser renderer show the screen live, with Skia
drawing on the GPU straight onto the page, at a usable frame rate?**

## What is in the way today (measured or read from the build)

| | Today | Live needs |
|---|---|---|
| Raster | `SkiaCpuPipeline`, ~44 ms per tap frame (`nSyncAndDrawFrame`) | `SkiaOpenGLPipeline` on WebGL2 |
| Skia | CPU only: the Ganesh/GL sources are under Skia's `android` target in `Android.bp`, so the host build never compiles them | Ganesh + GL with `GrGLMakeNativeInterface_webgl.cpp` (CanvasKit's path) |
| hwui | host build: `-DHWUI_NULL_GPU`, `platform/host/renderthread/RenderThread.cpp`; `EglManager` and `SkiaOpenGLPipeline` are Android-only sources | those two compiled for wasm, EGL from Emscripten's emulation over WebGL2 |
| Surface | none: Robolectric draws only when a capture asks (PixelCopy into an `ImageReader`) | an `ANativeWindow` that is the page's canvas, drawn every frame |
| Clock | moves per request | a frame loop: `requestAnimationFrame` → advance Robolectric's clock → Choreographer frame → draw |
| Java per frame | a tap: ~39 ms of Compose on CheerpJ, plus settle ~14 ms | unknown for a frame that only redraws — **the deciding number** |

The canvas is not the bottleneck: putting 720×1280 pixels on it costs about a millisecond.

## Plan, cheapest decisive step first

**0 — Can Java keep up? (½ day, decides go/no-go).** On the CPU pipeline as it is, time a frame that
only redraws: advance the clock one frame while the ripple plays, and while an `animate*AsState` runs
in a renderer bench composable (not in the app). If one Choreographer frame on CheerpJ costs more than
~30 ms of Java, no surface makes it live, and the cheaper options at the end are the answer.

**1 — Skia on WebGL, alone (1–2 days).** Build Skia's Ganesh + GL sources into the wasm (a separate
target in `build.py`, `SK_GANESH`, `SK_GL`, the webgl interface) and draw a recorded `SkPicture` of
CounterScreen onto a canvas from a C++ test entry. Measure the wasm size added, first-frame shader
compile time, and steady draw time.

**2 — hwui's GL pipeline (3–5 days, the bulk).** Compile `SkiaOpenGLPipeline` and `EglManager` into the
host build: patch the host `RenderThread` to own an `EglManager` and drop `HWUI_NULL_GPU` for it. Give
it an `ANativeWindow` backed by the page canvas, through Emscripten EGL's window surface. Expect patches
for EGL extensions hwui probes (`EGL_KHR_partial_update`, swap-with-damage, presentation time) that the
emulation lacks.

**3 — Two pipelines in one process (1–2 days).** Evidence frames must stay CPU-rasterised: the gate is
pixel-identical with the desktop renderer, and a GPU raster is not (anti-aliasing, gradients). But
`Properties::overrideRenderPipelineType` is global and fatal once set. Patch `CanvasContext::create`
to take the pipeline per renderer: CPU for captures, GL for the live surface.

**4 — The frame loop (1–2 days).** A `present` mode in the renderer: per `requestAnimationFrame`,
advance Robolectric's clock by real elapsed time, run the Choreographer frame, draw the root
RenderNode to the live surface. Render-thread animators (the ripple) advance because frames are now
drawn continuously. Stop the loop when nothing is animating.

**5 — Input (1–2 days).** Pointer events on the canvas as MotionEvents into the root view, instead of
semantics clicks. That is what makes a press, a drag or a scroll feel live.

Total: about 1½–2½ weeks after step 0, which can stop it on day one.

## How we know it worked

- CounterScreen drawn by Skia-GL on the page; differs from the CPU frame only by anti-aliasing.
- A tap plays the ripple to its end on screen; the evidence frame after it is solid (the open issue
  closed, or explained).
- Frame rate measured for a draw-only animation and for a recomposing one; target ≥ 30 fps for the
  first.
- Wasm size delta and first-frame shader compile time reported.
- The gate still holds (0 of 30,976 pixels differ) and desktop 7/7: evidence frames unchanged.

## Risks

- **Java per frame** (step 0): the CheerpJ floor. Recomposing animations will likely stay slow.
- **Emscripten EGL**: one canvas per context, no pbuffers; hwui expects Android EGL extensions.
- **Shader compilation**: Skia compiles programs lazily; the first frames of each new effect stall.
- **Wasm size**: Ganesh + the SkSL→GLSL backend add megabytes to a 6.6 MB module.
- **Threading**: the render thread runs on the page's main thread; WebGL is fine with that, and a
  long frame blocks the page.

## Cheaper alternatives, if step 0 says no

- **Deterministic animation evidence**: frames at declared times (0, 100, 200 ms …), asserted like any
  state. Fits motu's model; no live loop needed.
- **A faster CPU path**: wasm SIMD for Skia's raster pipeline, and raster only the damaged rectangle
  (a ripple touches a button, not the screen).
- **Stream a real device**: the emulator already beats the browser per request; streaming its screen
  gives live input and animation now, at the price of a server.
