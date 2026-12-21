# Android lagoon — a live WebGL surface (scope)

**Reference:** [16 — Android](../16-android.md). The in-browser renderer now lives in `packages/android-browser`,
experimental.

Status: step 0 done — GO, plan reordered; step 4 (the frame loop) works on the CPU pipeline; step 1 (Skia on WebGL2, alone) done — GO (2026-12-14; see "Step 1 — result"); steps 2 and 3 (hwui's live frame on WebGL2, evidence on the CPU) done; step 5 (the pointer as the app's finger) done; the follow-up plan — the live phone in the lagoon, app timers, the wheel, the keyboard, emoji/CJK fonts, other browsers, boot and caching, rotate/resize — done (2026-12-15; see "After step 5"); the boot class archive (−22% warm boot) and the lagoon published with the in-browser renderer — done (see the last two result sections). Follows [android-lagoon-wasm-spike.md](android-lagoon-wasm-spike.md).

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
720×1280. The animations are the renderer's own ([FrameBench.kt](../../packages/android/renderer/dev/motu/android/FrameBench.kt)),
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

How a frame is drawn ([LiveSurface.kt](../../packages/android/renderer/dev/motu/android/LiveSurface.kt)):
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
- `packages/android-browser/aosp-wasm/gl/build-bench.sh` links a bench against it. Skia's dependencies come from the CPU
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
it with `SkiaCpuPipeline`. `packages/android-browser/aosp-wasm/gl/SkiaWebGLPipeline.cpp` is a sibling of that class:
- a `SkiaPipeline`, so recording, display lists, damage and layers stay hwui's own;
- it renders into a Ganesh surface that wraps the page's `#gl` WebGL2 canvas (framebuffer 0);
- layers are Ganesh render targets on the same context;
- the window is still the `ImageReader`'s, but only its size is read. Nothing is queued into it, and
  the browser presents the canvas.

So the EGL extensions the plan worried about never come up.

**Step 3 came with it.** `CanvasContext::create` (a patched copy under `packages/android-browser/aosp-wasm/patches/`) asks a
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

## After step 5 — the rest of the plan, and the display

Each item drives the platform's own mechanism, never a second copy of it. Checks are headless Chromium
against the in-browser page (`web/index.html`, :8790) or the desktop renderer (:8787) and the lagoon.

**The live phone in the lagoon** (`packages/native-islands`, `motu-native-screen`). A `○ live` bezel button, off
by default so a flow's `click` stays a settled tap. Live: the pointer is the finger (multi-touch,
Ctrl+wheel pinch, the wheel), frames are ticked per animation frame, and every island reads its nodes
again once they go still. *Checked:* held on Add, 6 different frames in 0.8 s; the summary (another
island, through the region store) then reads Count: 1; live off, a click is a settled tap again.

**App timers.** Each tick reports `wakeInMs`: the earliest of the main looper's next task and Compose's
test scheduler's next event. The page comes back then, and the tick advances the time it was idle.
*Checked:* nothing ticks at rest for 3 s; a `delay` loop and a `Handler` post both fire 5 times in
5.5 s. Ignoring `wakeInMs` (mutation) fires each once.

**The mouse wheel**: `ACTION_SCROLL` from `SOURCE_MOUSE` through `dispatchGenericMotionEvent`. *Checked:*
3 notches move History's entry 358 → 166 px and back; the page itself does not scroll.

**The keyboard** (`Keyboard.kt`).
- Text goes through the focused view's `InputConnection`, as an IME's does, composition included.
- Keys are `KeyEvent`s dispatched to the window.
- The page shows its hidden input while `InputMethodManager` says the app wants a keyboard, which
  brings up a phone's own keyboard.
- Two fixes found on the way:
  - **Ctrl+A typed "a".** Robolectric's `ShadowKeyCharacterMap` ignores Ctrl. The `KeyMap` shadow
    returns no character when Ctrl, Alt or Meta is held, as the real map does.
  - **The first Ctrl+A after an IME commit selected nothing.** A text field reads keys against its
    last composition, and the page's keys arrived back to back with no frame between them. Now a key
    or text that follows another within one frame lets the app draw a frame first, as a person's
    typing always does. Without it (mutation) the check fails.
- *Checked:* typing, Backspace, IME composition ("にほん" → "日本"), Ctrl+A then Backspace (empty),
  Ctrl+A then "X".
- The lagoon's screen takes the keyboard the same way. The example app has no text field, so the
  lagoon port is typechecked, not exercised.

**Emoji and CJK fonts** are staged when the app's string resources use them, or with `MOTU_FONTS=all`.
They are declared in fonts.xml as Android's own fonts.xml declares them. *Checked:* "日本 한국 😀 →"
renders; with the default fonts, tofu.

**The ripple on the live view** (`WindowRenderer.kt`). A View's render-thread animators (a ripple's)
register with the window's renderer. The sandbox's window has none, so on the live GL view hwui logged
"Trying to start new animators … without an animation handle!" every frame, and the animators never
ran (seen on a phone's Chrome). A window the live view draws now has that renderer as its own, via
`ViewRootImpl.registerAnimatingRenderNode`. *Checked:* 28 warnings in the app journey without the
fix, 0 with it.

**Other browsers.**
- Firefox 162 (stock, driven over WebDriver BiDi): the app boots on WebGL2 in 34.5 s; taps and
  rotation work; no console errors.
- JSPI is what the native runtime needs. A browser without it (Safari, as far as known; not tried
  here) gets a clear line in the log and the legacy graphics (nodes, no pixels), not a failure deep
  in the boot. Checked by deleting `WebAssembly.Suspending` in Chromium.

**Boot and restarts.** The boot is ~37 s on a desktop.
- Where it goes: ~9 s to the native runtime, ~22 s for Robolectric's sandbox, ~4 s of first mounts.
  All of it is CPU, inside CheerpJ.
- What changed is everything that was network:
  - **HTTP caching.** The server sent `no-store`, so 192 MB over 1,320 requests on every boot. Every
    file now has a validator (`no-cache` plus an ETag: an unchanged file costs a bodiless 304).
  - **Content-addressed copies.** `stage.mjs` links each classpath jar under its own hash and each
    native runtime directory under the hash of its files (`/h/<hash>/…`, still only static files);
    the server marks them `immutable`. A rebuild re-downloads only what changed.
  - Measured with a 20 ms link emulated: second boot 6.4 MB instead of 192 MB, 109 requests instead
    of 1,243, 101.6 s → 61.3 s (DevTools throttling also delays cache hits, so the real gain on a
    phone is larger). On localhost, where the network costs nothing, 38.6 s → 37.2 s.
  - **CheerpJ's runtime** (its JDK, from its CDN) is preloaded in the ranges a boot reads
    (`preloadResources`, recorded with `cjGetRuntimeResources()` in `web/jvm/cheerpj-preload.json`).
    Not measured separately.
- Restarts avoided:
  - `↻ Relaunch` starts the app fresh in the running sandbox: 724 ms instead of a reload.
  - The display changes in place, and the address follows it, so a reload or a shared link keeps it.
- The CPU boot itself: see "The boot, profiled" below.

**Rotate and resize** (`Display.kt`, NRP `display {width, height} | {reset: true}`).
- It is a configuration change, as Android makes it. `RuntimeEnvironment.setQualifiers` gives the
  sandbox the new display. Then:
  - **The app's Activities** take it through `ActivityController.configurationChange`: one that does
    not declare the change is recreated, its saved state restored. The sandbox's relaunch does not
    add the new window, which a device's ActivityThread does, so the renderer adds it (`visible()`).
  - **The window the regions' screens live in** declares the change (`configChanges`: orientation,
    screen size and layout), as a Compose app's manifest commonly does, so Android delivers it in
    place and the islands keep their state. Undeclared, Android relaunched the window, and every
    island composed in it was gone.
- The display is the device's: every page on a renderer shares it.
- Controls:
  - On the in-browser page: a display bar (⟳ Rotate, presets, a custom size), `?display=640x360`,
    `window.nrp.display()` / `rotate()` / `displayNow`.
  - In the lagoon: the bezel's ⟳ and size menu; `display=<w>x<h>` in any state's address (so a
    landscape or tablet state is a URL like any other); the element's `display()` / `rotate()` /
    `displayNow`; `data-motu-display`.
  - A lagoon page that names no display asks the renderer for its own when it connects, so a check
    or a fresh tab never inherits another page's rotation.
- *Checked:*
  - A screen rotates to 1280×720 px with its island's state kept; a tablet is 1600×2560; reset
    returns to 360×640; a 10 dp display is refused.
  - In Settings with 5 chosen (not saved), rotating recreates both Activities and Settings still has
    5 (`rememberSaveable`); Save in landscape works.
  - In the lagoon, a what-if state at `display=640x360` keeps every node inside the screen.

**Found by the final look, fixed.**
- **Every region what-if state refused** ("the place 'controls' … is already filled"). The view
  remounts its islands at once, and an island unmounted while its mount was in flight never told
  the renderer. It now sends `unmount` in that case too; one connection's requests are taken in order.
- **Two pages on one region** (two tabs, two agents' checks) shared one arrangement, and the second
  page was refused. A screen is now one page's: the arrangement is keyed by the root and the
  connection. *Checked:* two tabs in two states of one region each show their own.
- **A settled frame after a key change showed the state before it.** The radio's dot animates, and
  the frame was captured on the animation's first frame, while the readable nodes already said 5.
  Settling now runs Compose's animations to their end, as it did for the View system's: it waits on
  the test frame clock's own `hasAwaiters`. An endless animation is refused after 5 s of sandbox
  time, as for Views; benches and a held finger are exempt. *Checked:* the frame after `keys {step:5}`
  is now byte-identical to a fresh mount at 5; before, it was identical to the step-1 frame.

## The boot, profiled — and the boot class archive

A warm boot (everything cached, localhost) took 37–38 s, all CPU. Profiled with Chrome's sampling
profiler, CheerpJ's generated-code counters, and Java stack samples (`?watchdog&sample=<ms>`):
- **Loading classes: ~13 s.** The sandbox loader defines 5,106 classes. Reading and inflating them
  took ~4.4 s, finding each among 183 jars ~2.5 s, defining them in CheerpJ 3.6 s, and MotuClassFix
  2.3 s (the app's and libraries' classes; the framework jar is fixed at stage time already).
  Robolectric's instrumentation: 0.09 s.
- **CheerpJ compiling Java to JavaScript: 1.3 s.** So caching its compiled code is not worth it, and a
  heap snapshot is not possible (closures, compiled WebAssembly, the page's objects).
- **The rest is running the start-up code once:** static initialisers through reflection (37% of the
  samples), Robolectric's sandbox, the Compose test rule and the Activity launch.

**The boot class archive** (`MotuBootClasses`, `tools/MotuBootArchive.java`, `web/record-boot.mjs`).
- `record-boot.mjs` boots each page mode with `?recordboot` and writes the classes the sandbox loader
  defined without instrumenting (5,220) to `build/boot-classes.txt`.
- `stage.mjs` packs, for each, the bytes the loader WOULD define — found where it looks (the framework
  jar, then the classpath), already fixed — into one file (49.6 MB), content-addressed like the jars.
  The bytes are rebuilt from the jars at every stage; only the list can be old.
- The loader reads it once (0.45 s). For a listed class it still asks Robolectric whether to
  instrument, and takes its normal path if so; a class not listed takes the normal path. A stale list
  costs speed, never correctness. `?noboot` turns it off.
- *Checked:* warm boot 29.6 s with it, 38.1 s without, same conditions, twice (−22%). The pixel gate
  is identical (`3edbaf57…`, 0 of 30,976 pixels differ from the desktop), the same 242,027
  delegators are rewritten, and the in-browser suites (app journey, display, finger, keyboard,
  timers, wheel, pinch) all hold.

## The lagoon on the in-browser renderer, and publishing it

A published lagoon's native islands used to need a renderer process the viewer could reach. Now the
renderer can be the in-browser one, published with the lagoon.
- **The bridge page** (`index.html?native&bridge`, in a hidden frame): boots the JVM without its own UI
  and answers each NRP message posted to it as the renderer process would — events one by one, then
  the terminal reply, frames as PNG. Evidence frames are the CPU raster's (as everywhere); live frames
  come from Skia on WebGL2, snapshotted off its canvas as each is flushed.
- **packages/native-islands:** a renderer address that is not `ws:`/`wss:` is a page; `FrameSocket` frames it
  and speaks postMessage in place of the WebSocket. Every island, the bezel's controls and the live
  phone are unchanged on top.
- **Paths:** the page reads what is beside it relative to itself, and passes its location to the JVM
  (`motu.root`); `MotuBrowserRunner` (AndroidJUnit4's delegate in the browser) reads the app's
  resources from there. CheerpJ's `/app/` is the server root, so `/app/__motu_tree/…` is a host path.
- **The host** (`packages/host`): file trees at `/__motu_tree/<hash>/<path>`, whole or by byte range,
  cached for good. A tree is a chunk listing its files as parts of 16 MiB — the framework jar is
  215 MB, over what one upload may be. The lagoon's manifest names every part and tree, so the record
  keeps them alive and the budget counts them once.
- **The CLI:** `motu lagoon publish --remote --native-web motu/android/build/web`. One tree per jar,
  per native runtime and for the boot archive, so a republish keeps every unchanged URL and the
  viewer's cache; the page's own tree carries `classpath.json` rewritten to the tree URLs.
- *Checked:*
  - Locally (lagoon on :8817, bridge from the page server): the counter region renders and a tap
    on Add reaches the summary island, with no socket to the desktop renderer; rotate, resize,
    `display=` and a what-if state hold; the live phone holds, with ripple frames in 30–50 ms on GL
    (80–300 ms on the CPU raster, which it used first).
  - Published to a local host: 592 MB in 423 parts and trees, 478 MB gzipped, sent in 17.5 s; an
    unchanged republish sends nothing, one after a restage 13 parts. The published lagoon renders
    in ~31 s in a fresh browser and a tap counts, with no renderer process anywhere.
  - Host tests (`file-tree`: ranges across parts, suffix, past the end, a missing part) and a CLI
    test that publishes a small build and reads it back through the rewritten URLs; its
    straddling-range assertion fails when the part arithmetic is broken.
  - Over a plain-HTTP LAN address (not a secure context, so no `crypto.subtle`): every reply hung on
    the frame digest. The page now hashes in JavaScript when it must (checked against Node's SHA-256
    at the padding boundaries); the published lagoon renders there in ~51 s from a cold browser.
- *Trimmed jars.* Two classpath jars carried what only the DESKTOP native loader reads:
  `nativeruntime-dist-compat` (165 MB, no classes: fonts 166 MB, linux/mac/windows libraries 67 MB,
  ICU data 26 MB, hyphen data 2 MB uncompressed) and the framework jar's own `native/` and `icu/`
  (108 MB). In a browser `motuLoadWasm` loads the wasm library and reads the fonts and ICU data
  staged under `native/` — unzipped from the ORIGINAL jars — so nothing asks the classpath for them.
  `stage.mjs` serves trimmed copies (`TRIM`, cached under `build/trimmed-jars/` by jar and rule;
  `MOTU_NO_TRIM=1` opts out); the desktop renderer's jars are untouched. The dist jar goes to 305
  bytes, the framework jar 225 → 182 MB, a published build 592 → 394 MB (the republish sent the 26
  changed parts, 163 MB gzipped). Checked: the pixel gate is identical (`3edbaf57…`, 0 of 30,976
  pixels differ, 242,027 delegators), the app page drives every screen with no hwui warning, the
  bridge suite holds, and the republished lagoon renders and counts a tap.
- *The boot, shown on the phone.* Until its first frame the phone's screen lists the boot's steps
  instead of black, each with its time, and a bar: the renderer opening, the Java runtime
  downloading, Java starting, the Android framework loading, Android set up, the graphics runtime,
  the application created, the activity launched, the first screen drawn. The page reports its own
  steps; the JVM reports its own through a browser-only native (`MotuProgress`, from `BrowserMain`
  and around the runner's `beforeTest`) — reporting only, nothing Android does moves. The bridge
  posts `motuNrpProgress`, `NrpClient.boot` holds it, and an island outside a phone shows it as one
  line. A renderer process shows "Connecting", and one that cannot be reached says so there. Warm,
  the steps take 0.3 / 0.7 / 4 / 5 / 0.8 / 0.4 / 8 / 9 / 2.5 s (31 s); the bar's shares are those.
- *A faster first visit.* A cold boot downloaded 162 MB in ~750 requests, the JVM's 128 KB jar reads
  one after another, from a host serving ~5.8 MB/s at ~60–170 ms a request. Two changes, packaging
  only:
  - the page fetches its three big files itself, from page load and at once, gzipped (`<file>.gz`
    from stage.mjs): the boot archive (50.8 → 15.9 MB) goes into the JVM's memory (`/str/`;
    `MotuBootClasses` waits for it at its first lookup, so the JVM starts meanwhile), the ICU data
    (28 → 11 MB) and the graphics runtime (8 → 3 MB, handed to the module as a blob URL);
  - `record-boot.mjs` also records the byte ranges a normal boot reads from each jar
    (`build/boot-ranges.json`, by name and content hash; a rebuilt jar drops out), and the page adds
    them to CheerpJ's `preloadResources`: a file's ranges come in one go when it is first opened.
  The packed class directories are now dated (`jar --date`), so a restage keeps their hashes.
  Cold, on motu.bulgarelli.dev: 82 → 60 s (the framework step 33 → 17 s); emulated (80 ms, 5.8
  MB/s) 117 → 70 s, 130 MB. What remains is ~180 jars opened one after another (their indexes are
  12 MB, the framework jar's alone 7 MB) and the classes the system loader reads (44 MB); merging
  the dependency jars would answer the first, at the price of service files, signed and
  multi-release jars.
- Limits: the viewer waits for the boot (~30 s warm, more cold); a held press shows ~3 frames in
  0.8 s where the desktop renderer shows 5; CheerpJ's runtime comes from its CDN, under its licence.

## A renderer on a server, streamed — and the choice on the bezel

On a phone the in-browser renderer is too slow to be the only way in (Firefox and Chrome on a
mid-range phone: 176 s to start Java, 818 s more for the framework). The lagoon can now ALSO use a
renderer process on a server, and the person picks.

- **Pushed frames.** Live, a socket client asks `stream {on, window}` instead of ticking. The
  renderer ticks on its own clock (up to 60/s) while something moves — a finger down, an animation,
  input it has not drawn, a due wake — and sends only what changed: the rectangle that differs from
  the last frame sent, as an RGB PNG (Sub filter, deflate level 1; `LiveStream.kt`), in a binary
  message (`MOTF`, a u32 JSON length, the JSON, the PNG). The page draws it on a canvas over the
  settled frame and acknowledges it (`ack {frame}`). Frames in flight are capped by the page's
  window, widened to cover the link's SHORTEST recent round trip at the frame rate — the distance,
  not the queue. At rest nothing is sent; coming to rest sends `{type:'stream', state:'still'}` and
  the page re-reads its islands. Live input restarts the rest count, so a keystroke ends with that
  notice too. The in-browser renderer still ticks (it runs in the page).
- **The choice.** `motu lagoon publish --native-web <dir> --native-server <wss://… | /path>`
  gives the lagoon both; the bezel shows "Server / In this browser", kept per browser (taking it
  reloads). Nobody chose: the server, and if it cannot be reached, this tab falls back to the
  browser by itself.
- **One live phone.** A renderer streams to one page; a second is told it is busy (and pointed at
  "In this browser"). A phone left idle for two minutes may be taken, and its page is told. Settled
  renders from several pages still queue on the one renderer. A held press belongs to the page that
  pressed: it is cancelled when that page goes away (a phone browser put in the background mid-press
  never sends the up) and before any settled request — which would otherwise wait for an idle a held
  press never gives, and wedge the renderer for everyone (found through the tunnel). Another page's
  settled request waits for the release instead (up to 1.5 s, in order with that page's others).
- **Several pages, one device.** Each page has its own copy of the screen, and a request brings its
  page's to the front. That front is now laid out AT ONCE (it used to be only at the next frame, so a
  tap right after another page's request landed on that page's island, and the event reached the
  wrong page); an island's events go to the page that owns it; each pushed frame brings the
  streaming page's screen back; and another page's work no longer counts as that screen moving (it
  never came to rest, so its islands were never re-read). Measured with a second page tapping every
  0.7 s: 12 of 12 live taps and 55 of 55 settled ones counted (before: 11 of 12, and the second page
  lost its islands).
- **A renderer that comes back.** A page whose renderer process restarted (or whose tunnel was
  re-made) used to keep talking to one that held none of its islands: every tap was refused ("not
  mounted"). The client now reconnects by itself (1 s, doubling to 15 s), every island mounts again
  with what it shows, a live screen asks for its stream again, and a tap that raced the remount is
  sent again after it.
- **A tap's cost is round trips.** Live input to a renderer process is sent as it happens (in order,
  not waiting for the previous answer): a release no longer waits a round trip for its press. What
  is left is inherent to motu's model — the count the app shows is region state, so it goes app →
  page (event) → app (keys) before a frame shows it: about two round trips. Through the host and
  the tunnel from a desktop that is ~180 ms; from a phone, each round trip crosses the host twice
  (phone → host → tunnel → renderer). A page's own island re-read that races a held finger now
  waits for the release instead of cancelling the press (a lost tap on the phone).
- **A slow link is bytes, not round trips.** On a real phone a tap took 4–10 s, and the renderer's
  log showed why: every answer was ready in milliseconds and then queued behind pictures. Two
  causes. The stream's window was widened from a round trip measured on a 41 KB frame, which on a
  slow link is download time, so up to 32 frames went out unacknowledged. And every time the frames
  went still, each island was re-read WITH its picture: three 18–44 KB images the stream's canvas
  already showed. Now the stream keeps the bytes in flight under what the link delivered in about
  0.2 s (BBR-style delivery-rate samples; always one frame), the round trip is measured only on
  small frames, and a re-read while streaming asks for `frame: "none"`: readable nodes and places,
  no picture (turning live off re-reads with pictures). On a link throttled to 15 KB/s a tap's event
  went from over 4 s (or never) to 0.34–0.56 s, the count on screen at 1.5–1.8 s, which is the changed
  pixels' own transfer time; only the first tap still waits behind the stream's first full frame.
- **VP9 frames, when the page can decode them.** Measured on a tapping session (six taps, 8.3 s): the
  PNG rectangles were 1,239 KB with a 41.6 KB first frame; VP9 in screen-content mode was 42–63 KB with
  an 11–17 KB key frame, its text indistinguishable by eye (H.264 120 KB; AV1 smaller but 4x slower
  to encode and decoded only on recent phones). The renderer runs one `ffmpeg` per stream (`Vp9Encoder`:
  whole frames in on stdin, IVF out, real-time settings — each frame back as its own packet in a few
  ms), and the page decodes with WebCodecs and draws on the same canvas. The page ASKS for it
  (`stream {codecs: ['vp9']}`) only when `VideoDecoder.isConfigSupported` says yes; the renderer
  answers with VP9 only when ffmpeg has libvpx-vp9. A decoder that fails anyway makes the page ask
  again without it (PNG from a whole frame on), and `localStorage['motu.native.stream'] = 'png'` asks
  for PNG only. Live VP9 is lossy (47 dB PSNR against the settled frame, no pixel visibly off); the
  settled frames, which the checks read, stay exact PNGs. On a link throttled to 15 KB/s a tap's count
  reached the screen in 0.25–0.37 s, against 0.56–2.4 s with PNG rectangles (bandwidth only: the
  emulation does not delay a WebSocket, so a real link's round trips come on top).
- **Flow control for small frames on a long link.** VP9's few-hundred-byte frames exposed two faults in
  the byte cap. An idle stream's delivery-rate samples measure how little it SENT (a 16 KB/s phone link
  read as 1 KB/s, one frame per round trip): as in BBR, a sample from an app-limited stream may only
  raise the estimate, and only a frame that was held back by the cap can lower it. And bytes in flight
  include the ones merely travelling: the cap is rate x (round trip + 0.2 s), not rate x 0.2 s. Through
  a proxy reproducing the phone's link (370 ms each way, 15 KB/s down), a tap's event reached the page
  in 0.86–0.90 s (about one round trip), with 31–37 frames per tap and the animation over in about
  2 s; PNG rectangles on the same link: 0.99–2.7 s, 6–17 frames, about 4 s.
- **The in-browser first visit is round trips, then nothing.** On a phone the in-browser renderer
  stalled after ~50 MB at ~100 KB/s. Traced: after the big files, the boot made ~700–960 jar reads,
  96% of them starting within 20 ms of the one before ending — CheerpJ reads a jar 128 KB at a time,
  each read waiting for the last, and its `preloadResources` are fetched the same way. ~100 KB/s is
  one 128 KB read per 0.7 s round trip, whatever the bandwidth. And the browser's HTTP cache keeps
  whole files but not range answers (a 206 was fetched again on every visit), so this happened on
  EVERY load. Now the page (web/index.html) fetches the recorded boot ranges itself, 16 at a time,
  answers CheerpJ's reads from them, and keeps every range and whole file from a content-addressed
  path in Cache Storage — never stale (the hash is in the path); a file of the same name under a new
  hash replaces the old one's entries. Measured at 700 ms of added latency: the published build took
  501 s to boot; locally (HTTP/1.1) 244 s before, 101 s after, and 31 s on a later visit with 0 MB
  from the network (the boot's own CPU: 25 s here). Re-record the ranges (`web/record-boot.mjs`)
  after the renderer changes: a rebuilt jar's ranges are dropped, and its reads go back to one at a
  time. CheerpJ's own JDK (from its CDN, in its own frame) is still read one range at a time: its
  free licence covers loading it from the CDN only, self-hosting is a paid tier.
- **Public mode.** `-Pmotu.renderer.public=true` refuses what only its operator may send
  (`shutdown`, `bench`, `frames`).
- **The server.** The lagoon host is too small to run one, so a machine that can lends it through an
  SSH reverse tunnel (`deploy/oracle/renderer-tunnel.sh`); caddy forwards `/__motu_renderer` to it
  (`deploy/oracle/README.md`).

Measured locally (desktop renderer, 720×1280): 57.7 fps on a moving screen, ~4–18 KB a frame, and the
composed canvas equals a full capture (0 of 921,600 pixels differ). Through motu.bulgarelli.dev and
the tunnel, from a phone-class browser (CPU ×4, phone screen and touch): the islands render 1.5 s
after opening (in-browser: 60–170 s); live on to the first frame 0.36 s; a press to its first
frame 140 ms; the ripple at 46 fps (frames 16 ms apart, a few 50–70 ms stalls); the shortest round
trip ~95 ms. A release reaches another island in ~1.4 s: the rest count, then each island re-read
over the link.

## Switching states, and the app as a screen

- **A state switch keeps the renderer.** Flows, what-ifs and region switches already re-rendered the
  lagoon in place. "As seeded" reloaded the page, and with it the JVM. It now does what a world change
  does: it rebuilds the region's stores, so its sources start again, and mounts from the seed. The gallery
  test checks that the page survives and that the sources were installed again, which fails on a plain
  remount.
- **A remounted island keeps its renderer slot.** An island that goes is held for 2 s. The island coming
  back to the same place mounts again under the same slot. The renderer gives the island a new
  generation (`key(name, generation)`), so its remembered state starts from the seed, inside a screen
  that stays composed. There are no unmounts, and the root composable is not composed again. On the
  desktop browser renderer the new state's frames arrive in 0.6–1.0 s, down from 0.8–1.3 s. Nobody
  coming back: the unmount goes after the hold.
- **A flow left mid-way stops.** A play is numbered per region, and another state, or "As seeded",
  supersedes it before its next step. Before this, its remaining clicks landed on the next state's
  islands.
- **The phone redraws without the boot panel.** A remounted phone shows its screen's last frame, dimmed,
  until the new one comes. The in-page flow player waits for islands still `data-motu-pending`, up to
  3 minutes, before it calls a control missing.
- **The app as a screen (`nativeApp`).** A screen's layout may be an element root. `nativeApp({ platform })`
  is the phone running the app's real Activities (NRP `app`), started as on a fresh install. Settings,
  History, Save's result and Back are the app's own. The bezel adds Back and Relaunch. The app's nodes
  are in the light DOM, for a flow, a reader and the keyboard. `app` requests take `picture`, the window
  as a live tick draws it. Nothing about Activities or navigation is declared in motu. Held: the app on
  the server and in the browser, live taps, rotation. Not yet: a world for an app, since this one has
  no backend.
- **The app screen follows the region the app shows.** Every `app` request carries `observe`: each
  declared composable, meaning each island's function and each region's root. The reply's `composed`
  lists those the top Activity holds, with their arguments.
  - **Where the arguments come from.** Compose keeps them in the group's restart lambda, as captured
    fields in declared order. The names come from the function's Kotlin metadata, as a binding reads
    them.
  - **What the gallery does with them.** It maps a composed root to its region and the island
    arguments to keys through `bind`. That region is then in view, as a region on a web screen is.
  - **What changes on screen.** The dock lists its states and says "the app shows settings (step 5)".
    The address carries `follow=settings`.
  - **Playing a state.** A state chosen there opens the region at its own station. The app's state is
    the app's, so a flow's seed cannot go into it. `follow` describes the view and does not address it:
    a copied link drops it, and the app starts at its launcher.
- **The example became an app with people in it.** The counter is replaced by *Settle*, a
  shared-expenses app: a group, its expenses, a filter per person, adding an expense, balances,
  the payments that settle the group, and who is "me". Its four Activities are four regions with ten
  islands. Its rules are plain Kotlin (`Ledger.kt`), unit-tested apart from Android. Its first launch
  reads `res/raw/sample_group.json`, the same file the evidence and the lagoon seeds import. What it
  asked of the renderer:
  - **Data classes and enums cross the wire.** Arguments are built by the class's primary constructor,
    read from Kotlin metadata, with the constructor's own defaults (`Values.kt`). Events and
    `composed` encode them back by the same names. An unknown field is refused and named.
  - **A parameter that moves between defaulted and given remounts its island.** Compose records no
    value for a defaulted parameter, so a later value went unseen. A summary seeded `{}` and then
    handed the group stayed empty. An app's own call site never does this; a seed does.
  - **The per-slot view lays out one island at a time.** Stacked in one column, a long list pushed the
    other islands off the window, and their captures were empty. An island that draws nothing answers
    with a one-pixel frame, because an empty list is a real state.
  - **Typing reaches Compose fields.** On API 30+, Compose asks for the keyboard through the insets
    controller, which the IME shadow does not record. The focused view's `onCheckIsTextEditor` does
    see it. Compose hosts every field in one view, so the connection is reopened when moving to the
    next field.
  - **A flow step waits for native islands before acting.** With four lanes sharing one renderer, a
    click landed on a frame that did not yet have the region's members.

- **A renderer on the viewer's computer, and a phone that is the page.**
  - **`motu renderer`** (`npx @motujs/cli renderer`) starts the renderer the project declares in
    `lagoon.config.json` (`native.renderer`). `motu lagoon serve` starts it too (`--no-renderer` leaves
    it out) and stops it with the lagoon. A published lagoon offers it on the bezel as "This computer".
    It is looked for only once chosen, because a public page reaching localhost makes a browser ask
    first. Until it answers, the page says how to start it and connects the moment it does. A renderer
    running another app is refused the same way: the page names the app that runs and waits for this
    one (see "Which app a renderer runs" in android-lagoon-poc.md).
  - **Only lagoon pages may drive it.** A renderer on a person's machine is reachable by every site
    their browser opens, so `motu.renderer.origins` (`MOTU_RENDERER_ORIGINS`) refuses any other
    Origin at the handshake. `motu renderer` always sets it: localhost and the lagoon hosts it knows.
  - **Immersive on a small screen.** The phone fills the viewport, the app is given exactly that
    display, and the page under it stops scrolling. A thin bar keeps Back, Relaunch, live, what
    happened, and ✕. Leaving gives the page its scrolling and the display back.
  - **What happened is a panel, not the last line.** Toasts, shares and errors are kept beside the
    device (a bottom sheet when immersive). A Toast is also drawn on the screen, where Android draws it.
  - **Live is the default for a person, on every renderer.** It is what scrolls and flings. A check
    (`navigator.webdriver`) keeps the settled screen; a page whose live phone someone else holds
    says so and stays settled.
  - **Neither a page leaving mid-tap nor a window not yet laid out stops the renderer.** Settling for
    the pages that stay logs what could not settle. A live tap does not wait for an animation the
    live frames show anyway. A window with no size yet is skipped until it has one.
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
