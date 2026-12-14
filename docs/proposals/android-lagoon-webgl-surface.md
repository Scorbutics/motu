# Android lagoon — a live WebGL surface (scope)

Status: step 0 done — GO, plan reordered; step 4 (the frame loop) works on the CPU pipeline; step 1 (Skia on WebGL2, alone) done — GO (2026-12-14; see "Step 1 — result"); steps 2 and 3 (hwui's live frame on WebGL2, evidence on the CPU) done; step 5 (the pointer as the app's finger) done. Follows [android-lagoon-wasm-spike.md](android-lagoon-wasm-spike.md).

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

## Step 0 — result: GO, and the frame loop comes before the GPU

Measured with NRP `frames` (the renderer advances the clock N frames of 16 ms and times each one; see
`Protocol.kt`), on CheerpJ in headless Chromium, warm (second pass), 30 frames per case, full screen
720×1280. The animations are the renderer's own ([FrameBench.kt](../../examples/android-hello/motu/android/src/dev/motu/android/FrameBench.kt)),
not the app's. `frame` is the Choreographer frame (clock, Compose recompose and layout); `capture` is
what draws it to pixels today (record, sync, CPU raster, PixelCopy into a bitmap).

| Per frame (ms) | idle | draw-only (turning square) | recomposing (square + text) | ripple after a tap |
|---|---|---|---|---|
| browser: frame, median | 6.6 | 9.6 | 17.3 | 2.3 |
| browser: capture, median | 20.4 | 23.2 | 24.4 | 21.8 |
| browser: frame + capture | 27 | **33 (~30 fps)** | **42 (~24 fps)** | 24 |
| capture split (`?profile`): Java / wasm | 10.6 / 10.7 | 11.9 / 13.0 | 13.5 / 14.0 | — |
| desktop JVM: frame + capture | 5.4 | 6.0 | 5.3 | 5.9 |

What it says:

- **Java keeps up.** The step's threshold was 30 ms of Java per frame. A live surface keeps the frame and
  the RECORDING, not the capture: recording is the capture's Java above the idle case (~1.3 ms draw-only,
  ~2.9 ms recomposing), so Java per live frame is about **9 ms draw-only and 19 ms recomposing**. The
  6.6 ms idle floor is partly the test harness (`advanceTimeBy` + `waitForIdle`), which a real loop
  does not need.
- **Nothing is drawn without a capture.** With `capture: none` the square's draw lambda never runs
  (`draws 0`): under Robolectric, recording happens inside the capture, not in the Choreographer frame.
  A live loop must therefore draw the root explicitly each frame — the capture path already does.
- **Half of today's capture is fixed overhead.** With nothing moving it still costs 10.6 ms of Java
  (PixelCopy, `ImageReader`, the bitmap) and 10.7 ms of wasm (a full-screen CPU raster). A live surface
  drops the first entirely; the GPU only replaces the second.
- **So the CPU path is already near live:** draw-only at ~30 fps and recomposing at ~24 fps,
  end to end, with today's pipeline and its overhead. A frame loop on it, drawing straight into a
  bitmap the page shows (no PixelCopy), is the cheapest way to see animations play.
- **The ripple is not on Robolectric's clock.** Its state after N frames depends on the number of
  render-thread draws and wall time, not consistently on either (desktop: 30 frames with no wall time
  stays mid-ripple, 2 frames comes out solid, 2 frames 600 ms apart slightly light). Open, and step 4's
  problem: a continuous loop is what render-thread animators expect.

Reordered plan: **4 (the frame loop) first, on the CPU pipeline**, with the capture's PixelCopy
replaced by a direct draw into a reused bitmap — it delivers live animation at ~25–30 fps without any
GPU work, and measures what the GPU would still buy. Then 1–3 (Skia on WebGL, hwui's GL pipeline, two
pipelines) only if raster is then the bottleneck: they take the ~11–14 ms of wasm raster per frame
to near zero, not the Java. 5 (input) is independent of both.

## Step 4 — first cut: the frame loop on the CPU pipeline

The spike page with `?native&live` ticks the renderer once per `requestAnimationFrame` (NRP `tick {dtMs}`,
the real time elapsed), and puts every frame it draws on the phone's canvas. "Spin a square" shows the
bench animation live; a tap on Add starts the loop and it stops by itself when nothing moves.

How a frame is drawn ([LiveSurface.kt](../../examples/android-hello/motu/android/src/dev/motu/android/LiveSurface.kt)):
one `HardwareRenderer` and one `ImageReader` for the window's lifetime (the capture builds a reader per
frame), record the root, `syncAndDraw` at the sandbox's clock, take the plane's bytes as they are.

Measured on CheerpJ, headless Chromium, the bench square turning, full screen 720×1280:

| | ms per frame |
|---|---|
| clock + Compose frame + main looper | ~5 |
| record the root (Java 3.3, wasm 3.7) | ~7 |
| raster the whole window (wasm) | ~1.7 |
| take the image and its bytes | ~4 |
| **renderer total** | **~17 → 35–42 fps on the page** |

What it took, each found by looking at a frame:

- **hwui skips a frame with no damage**, and Robolectric's `ImageReader` then waits forever. A frame is
  skipped before drawing (nothing dirty, nothing animating, nothing else happened since) or the root
  is invalidated so it draws. Rastering the whole window is cheap (~1.7 ms); recording and moving
  pixels are what cost.
- **An evidence capture consumes the views' dirty state** through its own renderer, so after a tap the
  live surface saw nothing dirty and re-showed the old frame. Any request but a tick now forces the
  next live frame.
- **Reading the image is the trap on CheerpJ.** The JNI bridge already copies the plane into a Java
  `byte[]`; walking it again through an `IntBuffer` cost ~13 ms a frame. The bytes go to the page as
  they are (BGRA — Skia's native order on the host build; the page swaps R and B).
- **Compose's test clock does not move the main looper.** `tick` advances both, else nothing the
  framework posts with a delay runs and `SystemClock` stands still.
- **A bench animation is drawn over the screen, not instead of it**, so the slots stay composed and
  the semantics ids a page holds stay valid (a tap after the bench failed with "Failed to inject
  touch input" before).
- The page updates the islands after a tap with `keys`, not a re-mount, so what they remember survives.

**The ripple — fixed.** The button kept a ripple's tint forever, in evidence frames and live. Three
causes, each found by reading the sandbox's state rather than the pixels:

1. **Render-thread animations never finish under Robolectric's native runtime.** On a hardware canvas a
   ripple animates with `RenderNodeAnimator`s on canvas properties; their end never comes back, so the
   session stays in `RippleDrawable.mRunningAnimations` and is drawn at a frozen value. The renderer
   sets `mForceSoftware` on every `RippleDrawable` in the window before its first draw: the same
   animations then run as `ValueAnimator`s on the main looper. (By reflection, not a shadow: the
   browser JVM's framework is linked offline against the shadows it knew.)
2. **Robolectric's Choreographer, unpaused, advances the clock by itself for every frame asked for.**
   A 400 ms `ValueAnimator` ended inside one 33 ms tick, and an endless one (a held ripple's noise)
   kept the main thread from ever being idle — anything waiting for idle hung. A tick now pauses the
   Choreographer and moves time by `dtMs` itself; animations play at the speed of the page's clock.
   (It cannot stay paused: Compose's `waitForIdle` waits for a Choreographer frame.)
3. **Before anything settles, the renderer runs View animations to their end** on the sandbox's
   clock, a frame at a time, drawing now and then (a released ripple starts its exit in its next
   draw). A settled frame is the state after the animations, deterministically; one still running
   after 2 s is endless and the request answers code 2 instead of hanging.

With it, **live input**: `input {action: "down" | "up"}` is a real `MotionEvent` to the window (Compose's
test injection waits for idle, which a held press never is), and `keys {live: true}` applies values
without a settled frame. On the page (`?live`) a button pressed with the pointer shows the ripple
growing under it, held, and fading after release while the count changes — then the settled update.

The ripple's cost: its runtime shader is SkSL interpreted on the CPU in wasm, and a frame showing a
ripple takes ~90–110 ms instead of ~12 (9 fps for the half second it shows). Of everything on this
path, that is what a GPU raster would actually fix.

Next on this path: raster only the damage is NOT worth it (raster is ~1.7 ms); the
record (~7 ms) and the looper/Compose frame (~5 ms) are where the time is. The GPU steps (1–3) would
take ~1.7 ms of raster away — not worth their weeks while the frame is this shape.

## Step 1 — result: Skia's GL backend on WebGL2, the ripple 50–120× faster

**What was built.**
- `build.py --gl` compiles libskia with Ganesh and GL (`SK_GANESH`, `SK_GL`) into
  `build/wasm-native-gl`:
  - the android target's GPU and SkSL→GLSL sources, minus AHardwareBuffer, EGL and Vulkan;
  - CanvasKit's WebGL interface (`GrGLMakeNativeInterface_webgl.cpp`).

  That is 819 compile steps, which compiled with no patches. The CPU build is untouched.
- `web/native/gl/build-bench.sh` links a bench against it. Skia's dependencies come from the CPU
  build's archives. The bench wasm, with Skia included, is 4.3 MB.

**What the bench draws.** Android's own ripple shader: `RippleShader.SHADER`, read at build time from
the android-all jar the renderer runs. It draws it over CounterControls' "Add" button (172×80 px) and
over half the screen (720×640 px), with the progress moving. Each frame is drawn twice: through a
WebGL2 `SkSurface`, and through a CPU raster `SkSurface` (today's path). GPU frames are timed to
completion (a 1-pixel readback).

Median ms per frame, headless Chromium:

| | Intel UHD 630 (ANGLE → GL) | SwiftShader (software GL) | Skia CPU raster in wasm (today) |
|---|---|---|---|
| Button | **0.5** | 1.1 | 57–59 |
| Half the screen | **2.5** | 12.5 | ~1,950 |

- **Context and first frame.** The context takes ~5 ms. The first GPU frame compiles the shader:
  93 ms cold, ~1.5 ms once the browser's shader cache has it.
- **Same frame, both paths** (progress 0.35, 7,361 pixels painted):
  - SwiftShader: identical to the CPU frame.
  - Intel GPU: 15 of 13,760 pixels differ, by at most 3 levels.

  So evidence frames stay on the CPU raster (step 3), as planned.
- **Software GL alone is enough to win.** Without a GPU (SwiftShader), the GL path is still ~50×
  faster than Skia's CPU raster in wasm. Skia's CPU pipeline interprets the SkSL; WebGL compiles it.

**What it settles.** The ripple's ~100 ms frames in the browser renderer are the CPU raster
interpreting a runtime shader. On WebGL the same shader costs 0.5–1 ms. That puts the ripple frame back
inside the ~10 ms frame the CPU pipeline already achieves for everything else. So step 2 (hwui's GL
pipeline) is worth its days for animation, though not for plain frames: their raster was 1.7 ms.

**Next: step 2.**
- Compile `SkiaOpenGLPipeline` and `EglManager` into the host hwui, over Emscripten's EGL on the
  page's canvas.
- hwui must then be built against the GL Skia, the same `SkUserConfig` on both sides.
- The live surface's `HardwareRenderer` draws to that canvas instead of an `ImageReader`. The
  per-frame readback and the page's pixel copy go away with it.

## Step 2 — result: hwui's live frame on WebGL2, and step 3 with it

**What changed from the plan.** It does not port `SkiaOpenGLPipeline`, `EglManager` or Emscripten's
EGL. hwui's frame already goes through one interface, `IRenderPipeline`, and the host build implements
it with `SkiaCpuPipeline`. `web/native/gl/SkiaWebGLPipeline.cpp` is a sibling of that class:
- a `SkiaPipeline`, so recording, display lists, damage and layers stay hwui's own;
- it renders into a Ganesh surface that wraps the page's `#gl` WebGL2 canvas (framebuffer 0);
- layers are Ganesh render targets on the same context;
- the window is still the `ImageReader`'s, but only its size is read. Nothing is queued into it, and
  the browser presents the canvas.

So the EGL extensions the plan worried about never come up.

**Step 3 came with it.** `CanvasContext::create` (a patched copy under `web/native/patches/`) asks a
weak hook, `motu_live_pipeline`, for each new renderer:
- The page arms it (`motu_webgl_arm`) just before the live view's renderer is made. That one renderer
  takes the WebGL pipeline.
- Every other renderer gets null and stays on the CPU raster. That covers every evidence capture.
- `Properties::overrideRenderPipelineType` is never touched.
- The CPU build links no hook, so its behaviour is the unpatched one.

**Wiring.**
- `link.sh` with `MOTU_GL=<the --gl build>` links the module against the GL Skia, adds the pipeline
  and allows WebGL2 only.
- The page loads that module by default where it shows the live view (`?live`, `?app`).
  - `?slots` loads the CPU module. It draws no live frames, and the evidence frames are the CPU's in
    both modules, so the extra 1.5 MB would buy nothing there.
  - `?cpu` keeps a live page on the CPU, and `?gl` takes the GL module anywhere.
  - A browser without WebGL2, or a staging without the GL build, falls back to the CPU module, and the
    page's log says which runtime it loaded.
- `PageBridge.liveOnCanvas()` answers yes only on a page that shows the live view (`?live`, `?app`).
  `LiveSurface` then skips the `ImageReader` readback, and a tick replies `frame: "gl"` with no pixels.

**Sizes.** The wasm is 8.08 MB against 6.58 MB on the CPU module (+1.5 MB). The page fetches only one
of them.

**Measured.** Hold "Add" for 1.5 s, release, and watch for 4 s (`?native&live`, headless Chromium):

| | CPU raster, then copied to the page | WebGL2, Intel UHD 630 | WebGL2, SwiftShader |
|---|---|---|---|
| Frames delivered | 44 (10.8/s) | **81 (20.0/s)** | 63 (15.6/s) |
| Renderer per tick, median / p90 | 12.0 / 83.8 ms | **14.2 / 20.1 ms** | 14.4 / 23.1 ms |
| Round trip per tick, median / p90 | 19 / 91 ms | **15 / 21 ms** | 20 / 28 ms |
| Worst tick (the first frame) | 289 ms | 310 ms | 380 ms |

- The p90 is the ripple frame. On the CPU it is the raster interpreting `RippleShader`; on WebGL it
  falls to the Java frame's own cost.
- What is left per tick is Java: the Choreographer frame on CheerpJ (step 0's floor). The ~14 ms
  median is now the ceiling, not the drawing.
- On the GPU the ripple's lighter fill is on screen by 800 ms into the press. On the CPU it appears
  only at 1,200 ms.

**A black frame, found and fixed.** The first cut unhid the canvas when the live renderer was made.
The first GL frame comes ~800 ms later: the live surface is created, and Ganesh compiles its programs.
Until then the page showed an empty WebGL canvas, which is black, over the CPU frame.

Ruled out first:
- A suspension inside a draw: a JS ticker never moved during one.
- A resize: `setSurface` ran once.
- A frame that was black once drawn: the centre pixel was never black after a flush.

The fix: the pipeline calls `motuGLFrame` after each whole frame, and the page shows the canvas on the
first one. `setSurface` also resizes the canvas only when its size moved, since a resize clears it.
After the fix, 0 of 60 screenshots and 0 of 179 animation-frame samples are black while the canvas is
visible.

**Checks.**
- The gate holds through both modules: 0 of 30,976 pixels differ, sha `3edbaf57…`. Evidence frames
  are unchanged.
- Desktop: 7/7.
- The multi-activity journey on `?native&app&gl`: every Activity's window gets its own WebGL pipeline
  on the one canvas, and navigation, the toast and the share all play.
- No WebGL `readPixels` during a live press.

**Left.**
- The first live frame costs ~300 ms (program compiles, then the browser's shader cache).
- The live page's ticks are Java-bound. Step 5 (pointer input as MotionEvents) is next on the plan.
- ~~Making `?gl` the default~~: done, for the pages that show the live view (see "Wiring").

## Step 5 — result: the page's pointer is the app's finger

**What was built.** NRP `pointer {phase: down | move | up | cancel, x, y, t}`:
- It arrives as `input` on the live screen (`?live`) and as `app` on the running app (`?app`).
- `Finger` (renderer) dispatches each phase to the window the device shows as a touchscreen
  `MotionEvent`. Nothing in it knows what is under the finger.
- A press and its ripple, a click, a slide off a button that cancels it, a scroll and its fling are the
  app's own handling of the stream: Compose's touch slop, clickable and velocity tracker. No second
  copy of any of it.
- The node-based `down`/`up` press is now a use of the same finger.

The page:
- Listens on the phone's screen (pointer capture, `touch-action: none`), so a phone on the LAN drags
  the app, not the page.
- Coalesces moves: one in flight, the latest position wins.
- Keeps the semantics overlay for the keyboard and screen readers.

Two things decided along the way:
- **A finger's time is its own.** Each message carries the event's `timeStamp`. `Finger` lays the
  stream on the sandbox clock from the DOWN, with the gaps the person made, never going back.
  - Stamped with the sandbox clock alone, a flick's moves arrived at almost the same instant, and the
    up arrived after whatever a tick had advanced.
  - Compose's velocity tracker takes a pointer still for 40 ms as stopped, so there was no fling at all.
- **An up settles only when the app navigated.** In `?app`, the up follows what the click started or
  finished, as a tap does, and settles only if there is a new Activity to show. Otherwise a fling would
  be cut short.
  - The cost: the up's reply holds the semantics from before the click's recomposition.
  - The page reads the app's state again once the frames go still, so the overlay follows by about a
    second. The pixels do not lag.

**Checks** (headless Chromium, a real mouse, `?gl`, asserted on what the app answered):
- `?live`: press and release on Add counts one.
- `?live`: press, slide 150 px off Add and release counts none. With the page's moves removed
  (mutation), it counts one, so the check fails as it should.
- `?app`: 60 finger taps count 60.
- `?app`: on History, a 200 px slow drag scrolls 184 px, which is the drag less the touch slop.
- `?app`: a 100 px flick moves the list 84 px under the finger, then the fling carries it another
  173 px after the finger lifts, in the live frames.
- The multi-activity journey (every click now a finger) passes on both modules, toast and share
  included.
- The gate holds (0 of 30,976 pixels differ), desktop 7/7, the app's tests pass, `motu check` passes.

**Left.**
- ~~One finger~~. Multi-touch is done:
  - Every page pointer is a finger in ONE stream: `ACTION_POINTER_DOWN`/`_UP`, and moves carrying
    every finger. Each gets the lowest free Android pointer id, as a device assigns them.
  - Only the last lift is the gesture's `up` (a non-last one replies `lift`).
  - A trackpad pinch (the browser's Ctrl+wheel) is two fingers either side of the cursor.
  - The `pinch` live bench is a square under Compose's `transformable`, with its transform on each tick.

  Checked with two real touch points (CDP):
  - Past Compose's touch slop, the scale follows the gap's ratio exactly (×1.500, ×0.667), and the
    rotation follows the fingers (+45.0° for +45°).
  - The trackpad pinch zooms, and the page itself does not.
  - Accepting one finger only (mutation) fails all three.

  Compose spends a gesture's first ~16 dp on its slop: that part of a pinch never zooms, as on a
  device. The test asserts from mid-gesture for that reason.
- Moves are coalesced, so a very fast drag sends fewer samples than the browser saw.
  `getCoalescedEvents()` could send them all if a fling ever reads short.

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
