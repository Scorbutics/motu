# Spike A: the Android renderer in a browser JVM (CheerpJ)

**Status (2026-12-17):** history. The reference is [16 — Android](../16-android.md); paths here predate the move
to `packages/android` and `packages/android-browser` where noted.

**Question.** Can the Robolectric renderer from the Android lagoon POC run inside the browser tab, on a JVM
compiled to WebAssembly, so that a published Android lagoon needs no server beyond static files?

**Answer: yes.** The unmodified renderer runs Robolectric, the Android framework and the app's own
Compose code entirely inside a Chrome tab on CheerpJ 5, served as static files. It passes the spike
gate: it mounts islands by name with a seed, reports their semantics, and raises their output events
when tapped. Getting there took two workarounds for two CheerpJ VM bugs, both now reduced to small
standalone reproductions. Both workarounds are confined to three browser-only classes; neither touches
the app or the desktop renderer.

Setup: Robolectric 4.18.1, SDK 35, LEGACY graphics (semantics, no pixels), CheerpJ 5.0, Java 17, Chrome.
Code: `packages/android-browser/`.

![the counter region running in the tab](android-lagoon-wasm-spike.png)

## Result

| | Browser (CheerpJ) | Desktop JVM (WebSocket renderer) |
|---|---|---|
| Renderer booted | 43 s | ~4 s |
| Both islands mounted, page ready | 49 s | — |
| Mount `CountSummary{count:3}` | `Text "Count: 3"`, 483 ms | — |
| Tap Add | `onIncrement [1]`, then one settled reply | same |
| Warm re-mount, median of 10 | 230 ms (185–324) | 36 ms |
| Tap, median of 5 | 184 ms | — |
| Seed missing a required parameter | error 1, same message | same |
| Downloaded per cold load | 146 MB (73 MB of the 207 MB framework jar, read with Range requests) | — |

In the page, clicking the rendered Add button runs the region's rule. `onIncrement` writes `count`,
and both islands re-render, through "1 tap / Count: 1" to "2 taps / Count: 2".

The desktop gate still holds after the transport refactor (`node scripts/android-gate.mjs`: 7/7, the
same PNG hash `fdf4e7a26b69`, warm re-mount median 36 ms).

## The two CheerpJ bugs

CheerpJ's VM (interpreter, JIT, class definition) is closed source, so both bugs were isolated from the
outside. Its class library is OpenJDK, and Robolectric is open source, so the workarounds go there.

### 1. `MutableCallSite.setTarget` is ignored once an `invokedynamic` is linked

Reproduction: `web/cheerpj-bugs/MutableCallSiteSetTarget.java`, 50 lines (it uses ASM to emit the
`invokedynamic`).

CheerpJ takes a snapshot of the call site's target when it links the `invokedynamic`. A `setTarget`
after that is ignored, whether it comes later or inside the bootstrap method itself. Robolectric's
bootstrap creates the site and then sets the target, so every intercepted framework call failed with
"uninitialized call site", starting in `android.os.Bundle.<clinit>`.

Workaround: `web/patches/…/RoboCallSite.java`, same name and API as Robolectric's class. The target
that gets linked never changes: it is a trampoline that reads the current target from a holder on every
call (`foldArguments(exactInvoker(type), holder::get)`). `setTarget` writes the holder.

### 2. Constant-pool index 0 is read as a real entry in `InnerClasses` / `EnclosingMethod`

Reproduction: `web/cheerpj-bugs/AbsentConstantPoolIndex.java`, 20 lines, `javac` only. It declares
`static Object X = new Object() {};` and asks for the class's declaring class.

The class-file format uses index 0 to mean "absent" in two places:
- the `outer_class_info_index` of an anonymous or local class's `InnerClasses` entry;
- `EnclosingMethod.method_index`, for a class created in an initializer.

CheerpJ dereferences index 0 anyway, and reads past the constant pool into whatever lies after it in
memory:

| Call | HotSpot | CheerpJ |
|---|---|---|
| `getDeclaringClass()` on any anonymous class | `null` | `ClassNotFoundException` naming garbage (`"able?"`, `".ServiceManager$ServiceNotFoundException"`) |
| `getEnclosingMethod()` on an anonymous class in a static initializer | `null` | a 22 KB "signature" made of the raw bytes of unrelated classes |
| `getEnclosingClass()`, `getSimpleName()`, `getModifiers()`, `MethodType.toString()` on such a class | normal | a corrupted object, a hang, or a plausible wrong answer; the result changes from run to run |

The JDK's own method-handle code calls these methods, so does Robolectric's shadow lookup
(`getCanonicalName`), and Android's `SystemServiceRegistry` creates about 146 anonymous classes in its
static initializer. The renderer hung on the 11th of them, `SystemServiceRegistry$11`. Earlier ones
happened to hit garbage that raised an exception Robolectric catches.

Workaround: `web/patches/…/MotuClassFix.java`, one ASM pass run by the patched `SandboxClassLoader` on
every class it defines (framework, androidx, Compose, the app). It drops exactly the `InnerClasses`
entries with no outer class and the `EnclosingMethod` attributes with no method. Affected classes then
reflect as top-level classes: their simple name is the binary name. Their bytecode and every other
attribute are unchanged. Checked on CheerpJ: every reflection call on the fixed `$11` answers cleanly.
Classes defined outside the sandbox (the JDK, JUnit, Robolectric itself) are not rewritten, and none of
them has hit the bug yet.

### How bug 2 was found, with no thread stacks

CheerpJ returns an empty `Thread.getAllStackTraces()`, and Chrome's profiler shows one minified runtime
function. Each probe below narrowed the location and is kept behind `-Dmotu.watchdog`:

1. **Order of HTTP requests** (`serve.mjs /__log`): what the JVM read last.
2. **Call ring in the trampoline**: every framework call passes through the patched `RoboCallSite`, so it
   remembers the last 64 call sites.
3. **`Thread.stop()` on the silent thread**: its `ThreadDeath` lands in the frame where the thread was
   stuck.
4. **Loader phases** in the patched `SandboxClassLoader`: which class it is loading, and whether it is
   reading, instrumenting or defining it.
5. **Breadcrumbs** in temporary copies of Robolectric's `InvokeDynamicSupport`, `ShadowWrangler` and
   `ShadowMap` (since removed). They led to `getCanonicalName()` on an anonymous class, which the
   reproduction then confirmed without Robolectric.

## Also needed

- `robolectric.sqliteMode=LEGACY` as well as LEGACY graphics. Robolectric loads its native runtime
  whenever any mode is NATIVE, and SQLite defaults to NATIVE.
- A static server that supports HTTP Range requests (`web/serve.mjs`). CheerpJ reads jars lazily.
- CheerpJ logs "JIT failure" for two `java.lang.reflect.Proxy$ProxyBuilder` methods. They run
  interpreted, and nothing breaks.

## What is built

| Piece | Role |
|---|---|
| `Transport.kt` | The renderer's NRP transport is pluggable: `ws` (desktop), `stdio`, `page` (two JNI natives the page implements: `PageBridge.poll()` / `send()`). |
| `motu.gradle` → `motuClasspath` | Writes the renderer's test classpath to `build/classpath.txt`. |
| `web/stage.mjs` | Builds the static directory: 182 classpath jars, the app's resources, `test_config.properties` rewritten to `/app/…`, the compiled `web/patches/` first on the path, and the framework jar for offline resolution. |
| `web/serve.mjs` | Static server with Range support; `/__bytes` and `/__log`. |
| `web/index.html` | Boots CheerpJ, implements the NRP natives, paints semantics as HTML, and applies the counter region's one rule by hand. |
| `web/patches/` | `RoboCallSite` (bug 1), `SandboxClassLoader` + `MotuClassFix` (bug 2), `BrowserMain` (entry point and watchdog). |
| `web/cheerpj-bugs/` | The two reproductions, ready to send to Leaning Technologies. |

## Raw speed, for reference

| | HotSpot | HotSpot `-Xint` | CheerpJ |
|---|---|---|---|
| Inflate the 16.7 MB `resources.arsc` | 98 ms | 253 ms | 1,389 ms |
| 20M small calls | 42 ms | 1,283 ms | 252 ms |
| `ByteBuffer.getInt` over 16.7 MB | 13 ms | 2.7 s | 467 ms |
| Robolectric's Java `libandroidfw`: load framework resources | 290 ms | 964 ms | 2,597 ms |

## What remains open

- **Pixels.** NATIVE graphics need Robolectric's native runtime (`libandroid_runtime.so`, Skia), which a
  browser JVM cannot load. The page shows semantics as HTML. Real frames would need that runtime
  compiled to wasm and bound through CheerpJ's JNI-in-JS (spike B).
- **Cold start (43 s) and size (146 MB).** Both are the first things to work on:
  - a stripped framework jar holding only what the sandbox loads;
  - leaving out BouncyCastle (5.8 MB, loaded only to install a security provider);
  - caching with a service worker instead of `no-store`;
  - possibly a CheerpJ snapshot of the booted sandbox, if CheerpJ can provide one.
- **The motu side.** `@motujs/native-islands` still talks to a WebSocket. It needs to talk to this transport,
  render semantics when there are no frames, and let the lagoon apply the region's rules instead of the
  page doing it by hand.
- **Coverage.** Only this example has run. Each new Android code path may reach another CheerpJ gap.
  The watchdog probes are what to use when that happens.
- **Licensing.** CheerpJ is free for personal, evaluation and non-commercial open-source use. Commercial
  use needs a paid licence.

## Reproduce

```sh
cd examples/android-hello
./gradlew :app:motuClasspath
PATH=<a JDK 17>/bin:$PATH MOTU_APP_ROOT=examples/android-hello node packages/android-browser/stage.mjs   # needs javac + jar
MOTU_APP_ROOT=examples/android-hello node packages/android-browser/serve.mjs                            # http://127.0.0.1:8790/
```

Diagnostics: add `'motu.watchdog=20', 'motu.stopStuck=true'` to `javaProperties` in `index.html`.

# Spike B: pixels — Android's own graphics runtime, compiled to wasm

**Question.** Can the browser draw real frames by running the same native code Robolectric runs on the
desktop, rather than a re-implementation? That code is AOSP's host `libandroid_runtime`: hwui (CPU
Skia pipeline), Skia, minikin, harfbuzz, ICU, freetype and androidfw. Robolectric ships it as
`librobolectric-nativeruntime.so` inside `nativeruntime-dist-compat`.

**Answer: yes.** The runtime compiles to one wasm module, which CheerpJ loads through a JNI bridge
written for the spike. Robolectric's NATIVE graphics mode then runs in the tab, unchanged apart from
its loader. Gate: `CountSummary{count:3}` renders in the browser to a PNG whose sha256 is
**byte-identical** to the desktop frame
(`fdf4e7a26b69ac57c0e8762f6d8f404f092cf20de8af9f9800c90be33a0f720e`). Taps work: Add →
`onIncrement(1)` → both islands re-render ("1 tap", "Count: 1").

Setup: Robolectric 4.18.1, SDK 35 (android-all `ALR1.240830.041`), NATIVE graphics, CheerpJ 5.0,
emscripten with JSPI, Chrome.

## Result

| | Browser, NATIVE (wasm) |
|---|---|
| wasm module (-O2) | 6.6 MB (2.4 MB gzip) |
| ICU data | 28 MB (10.4 MB gzip). The largest download, and never trimmed |
| `JNI_OnLoad` | 657 ms: 866 natives registered, 7 upcalls |
| Renderer booted | ~45 s (the wasm part of it about 2 s) |
| First mount (`CountSummary{count:0}`), with the first frame | 2.9 s |
| Second island's first mount | 1.2 s |
| Gate re-mount `CountSummary{count:3}` | 560–620 ms the first time; 390 ms warm |
| First tap, cold: event out, then both islands re-rendered | 2.7 s (1.4 s to the event, then 0.9 s / 1.4 s) |
| Warm, median of 4: re-mount summary · tap Add · re-mount controls | 391 · 453 · 626 ms |

The first tap pays for CheerpJ compiling the paths it has not run yet. Warm requests are 3–4× faster.

## Where a request's time goes

`?profile` makes every reply carry the renderer's time per step (`phases`, from `-Dmotu.phases=true`)
and the page's counters for the same steps (`prof`): Java→native calls, upcalls into Java, and their
wall time. Warm medians, a 313×160 frame:

| step | re-mount summary | tap Add | what it is |
|---|---|---|---|
| tap | — | 128 ms | `performClick` and the event |
| settle | 211 ms | 51 ms | recomposition, layout and draw recording |
| semantics | 28 ms | 29 ms | reading the tree for the reply |
| capture | 148 ms | 221 ms | `captureToImage`. The raster itself (`nSyncAndDrawFrame`) is ~45 ms of it |
| frame out | 2 ms | 3 ms | was 26–29 ms as a PNG (encode 5–7, SHA-256 in Java 16–22) |

Over all warm requests, 4,496 natives took 2.3 s of 5.7 s: 40% of the wall time, at **0.5 ms per
native call on average**. Upcalls into Java account for only 0.19 s of it. Most of those calls do
almost nothing: `RenderNode.nHasIdentityMatrix`, `Matrix.nPreTranslate` and `Paint.nGetFlags` are
each called 10–40 times per request. The other 60% is the framework and Compose running as Java on
CheerpJ.

So drawing on the CPU is not the bottleneck, and a GPU would not move these numbers. The levers, by
expected size:

1. **Cheaper crossings**, done below: a native that never calls back into Java is now called
   synchronously.
2. **Fewer steps on the JVM**: the capture path, and semantics read once per request.

### Natives that cannot call back are called synchronously

The cost is not the Java→wasm boundary itself. It is a native that returns a *promise*: CheerpJ
parks the Java thread and resumes it later. A native that returns its value directly costs a few µs.
The other direction cannot be made cheap, because CheerpJ has no synchronous way from JS into Java.
Any native that *might* call back must stay async.

Which natives can never call back is proved at link time, not guessed. Calling a JSPI function
synchronously traps if it reaches a suspending import. `packages/android-browser/aosp-wasm/sync-natives.mjs` reads the
module's call graph and propagates "may suspend" backwards from the bridge's `__asyncjs__*` imports.
Its inputs are:

- direct calls;
- indirect calls, which may reach any table function with the same signature;
- the link's symbol map (`--emit-symbol-map`; the wasm is byte-identical with it).

Two refinements, both justified from the module itself:

- **`operator new`'s new-handler call is ignored.** No `set_new_handler` is linked, so the handler is
  always null. Without this, everything that allocates counted as "may suspend".
- **Process-ending functions do not count** (`abort`, `__android_log_assert`, `std::terminate`, …).
  A sync native that reaches one traps instead of aborting, and dies either way. What is lost is
  HostRuntime's abort hook printing the pending Java exception.

`link.sh` writes `motu_native.sync.json`. The bridge calls those natives through the raw table
function instead of `WebAssembly.promising`. `?nosync` turns this off.

Result: 372 of the 926 registered entry points qualify. Over the same warm requests, 2,989 of 4,496
calls are now sync, and the time in natives fell from 2.28 s to 1.35 s:

| warm median | all through JSPI | sync where proved |
|---|---|---|
| re-mount summary | 391 ms | 344 ms |
| tap Add | 453 ms | 359 ms |
| re-mount controls | 626 ms | 537 ms |

The gate still holds pixel for pixel, and the run logged no trap or bridge error.

The remaining async natives make about 100 calls in a capture. Half of their time is real drawing
(`nSyncAndDrawFrame`, ~48 ms).

Much of the rest calls through the `JNIEnv` table. That is an indirect call by signature, so a
native that only reads an array (a sync bridge op) looks like one that calls a Java method. The next
precision step would read the table offset each `env->X` loads, so each call resolves to the one JNI
function it names.

After that, what is left is Compose and the framework running as Java on CheerpJ: 70% of a request.
Nothing on the wasm side moves that.

### Frames as pixels, not PNGs

On the page transport, the renderer reads the bitmap with one `Bitmap.getPixels` call. It hands the
`int[]` to the page through `PageBridge.frame`. The page swizzles it into an `ImageData`, draws it
into a `<canvas>` and hashes the RGBA bytes with `crypto.subtle`. The renderer no longer encodes,
hashes or base64s anything. `"frame": "png"` on a request still returns the PNG, and a socket client
(the desktop lagoon, the gate) always gets PNG.

Checked: the raw `CountSummary{count:3}` frame is pixel-identical (0 of 30,976 differ, all opaque) to
the desktop PNG `fdf4e7a26b69`. A `frame:"png"` request for the same state still hashes to
`fdf4e7a26b69`.

## Three platforms, the same renderer

The renderer also runs as an instrumented test on a device or emulator (`motu.gradle`'s `androidTest`
wiring; NRP over its WebSocket through `adb forward`). One driver then sends the same requests to all
three. Emulator: API 36 x86_64, KVM, 4 cores, SwiftShader GPU, density 420 (frames 485×231 vs 370×176).

| warm median | desktop Robolectric | browser (CheerpJ) | emulator |
|---|---|---|---|
| re-mount summary | **20 ms** | 326 ms | 115 ms |
| tap Add | **63 ms** | 350 ms | 253 ms |
| re-mount controls | **27 ms** | 505 ms | 133 ms |

| re-mount summary, by step | desktop | browser | emulator |
|---|---|---|---|
| settle | 8.6 | 175 | 50 |
| semantics | 1.1 | 19 | 18 |
| capture | 4.7 | 120 | 42 |
| frame out | 2.2 (PNG) | 1.6 (raw) | 4.6 (PNG) |

The desktop wins, by a lot. Robolectric's clock is paused and its looper drained on demand, so a
request never waits for a vsync or a GPU. A device does real frames: settle waits on the frame clock,
and capture is a `PixelCopy` through the GPU (here a software one).

### Why the browser is slow: every framework call costs ~28 µs

NRP `bench` times one kind of call inside the renderer (ns per call):

| case | desktop | browser | emulator |
|---|---|---|---|
| `java.loop` (arithmetic) | 0.9 | 36 | 0.8 |
| `java.alloc` | 0.3 | 30 | 25 |
| `java.hashmap` | 49 | 84 | 90 |
| `java.interface` | 12 | 52 | 77 |
| `framework.rect` (`Rect.set` + `width`, no shadow) | 0.3 | **27,557** | 6.6 |
| `framework.sparseIntArray` | 10 | **28,737** | 20 |
| `shadowed.uptimeMillis` | 5.1 | **10,905** | 75 |
| `native.matrixPreTranslate` | 13 | **29,016** | 109 |

Plain Java on CheerpJ is in the emulator's range: allocation, maps and interface calls are within
1–2×. A call into any `android.*` method costs ~28 µs, 4,000× the emulator. Under Robolectric every
framework method is entered through `invokedynamic` and a chain of MethodHandles (the ShadowWrangler's
target, plus Spike A's trampoline around CheerpJ's `MutableCallSite` bug).

A standalone measurement isolates it (`web/bench/MhBench.java`: the same shapes outside Robolectric):

| per call | desktop | CheerpJ |
|---|---|---|
| direct static call | 0.3 ns | 10 ns |
| `MethodHandle.invokeExact` | 3.4 ns | **1,437 ns** |
| `MutableCallSite` invoker | 3.5 ns | 4,459 ns |
| Spike A's trampoline | 7.4 ns | 4,308 ns |
| guard + filter chain | 3.7 ns | 3,941 ns |
| trampoline + chain | 5.8 ns | 6,863 ns |

On CheerpJ a MethodHandle invocation costs microseconds, and every layer adds more. Robolectric
stacks several per call, and Compose makes thousands of framework calls per request. That, more than
the native crossings, is the browser's floor. LEGACY mode (no natives at all) already took 230 ms per
re-mount.

### Direct calls where no shadow is involved

The framework jar is instrumented ahead of time. Every `android.*` method is a delegator: load the
arguments, `invokedynamic`, return. In the browser, `MotuClassFix` (already applied to every class
the sandbox defines) gives each delegator a prologue:

- The first call asks `MotuDirect.decide`, which caches the answer in a static byte field on the
  class.
- `decide` asks the sandbox's own `RobolectricInternals.findShadowMethodHandle`, the lookup the
  `invokedynamic` would make.
- No shadow → the delegator calls the original body directly. "Call the native by default" → it
  calls the `$$nativeBinding` directly. Anything else → the `invokedynamic`, unchanged.
- Decisions start once the test body runs (the shadow map is final then). Before that, every call
  takes the `invokedynamic`.

What is given up in the direct cases:

- the per-class SwitchPoint, which Robolectric invalidates when the shadow map changes between test
  classes (the renderer is one test);
- `cleanStackTraces`, which is cosmetic.

`?nodirect` turns it off.

Result: 34,863 delegators rewritten. In a session, 1,432 methods were decided "original" and 148
"native binding"; 73 have real shadows and keep the `invokedynamic`.

| | before | direct calls |
|---|---|---|
| `framework.rect` | 27,557 ns | **34 ns** |
| `native.matrixPreTranslate` | 29,016 ns | 2,367 ns (the native crossing is what remains) |
| `shadowed.uptimeMillis` | 10,905 ns | 14,637 ns (unchanged path) |

| warm median | desktop | browser before | **browser, direct calls** | emulator |
|---|---|---|---|---|
| re-mount summary | 20 ms | 326 ms | **166 ms** | 115 ms |
| tap Add | 63 ms | 350 ms | **223 ms** | 253 ms |
| re-mount controls | 27 ms | 505 ms | **229 ms** | 133 ms |

The browser now taps faster than the emulator and re-mounts within 1.5–1.7× of it. The gate
still holds pixel for pixel.

The cost is boot: +7 s (46.5 s → 53.4 s). The class loader now builds a tree for every candidate
method to check its shape. A streaming matcher would avoid most of it.

### Static shadow methods, through generated stubs

A static shadow cannot be named in the delegator's bytecode: the class is rewritten when it loads,
and the shadow is only known when Robolectric resolves it. A MethodHandle with a constant call site
still costs 1.6–2.2 µs on CheerpJ, and reflection 17.5 µs, so neither helps. What does help is that
CheerpJ resolves a class reference lazily, when the branch first runs (`MhBench`: a hot method with a
reference on an untaken branch never asked the loader for it).

So a static delegator's prologue has a fourth outcome:

- It calls `Owner$$motu$directN.call(args)`, a class that does not exist yet.
- When Robolectric's handle is exactly a static shadow method with the delegator's signature
  (`MethodHandles.reflectAs`), `decide` records a plan and returns 4.
- The sandbox loader, asked for that class, generates it. It calls a second stub in the shadow's
  package, because `@Implementation` methods are usually `protected`. That stub calls the shadow
  method.

(At this step) instance shadows, `@Filter`s and decorated handles keep the
`invokedynamic`.

In a session: 36 static shadows direct, 37 methods still through `invokedynamic`.

| | before | direct calls | + static shadows |
|---|---|---|---|
| `framework.rect` | 27,557 ns | 34 ns | 27 ns |
| `shadowed.uptimeMillis` | 10,905 ns | 14,637 ns | **56 ns** |
| `native.matrixPreTranslate` | 29,016 ns | 2,367 ns | 1,748 ns |

| warm median | desktop | browser before | direct calls | **+ static shadows** | emulator |
|---|---|---|---|---|---|
| re-mount summary | 20 ms | 326 ms | 166 ms | **115 ms** | 115 ms |
| tap Add | 63 ms | 350 ms | 223 ms | **153 ms** | 253 ms |
| re-mount controls | 27 ms | 505 ms | 229 ms | **170 ms** | 133 ms |

The browser now matches the emulator on a re-mount and taps 1.6× faster. The gate still holds pixel
for pixel.

What is left, in order:

1. **Native crossings** (~1.7 µs each, hundreds a request). The next step is the `env->X` precision
   in `sync-natives.mjs`.
2. ~~The 37 instance shadows~~ — done, see below; it bought nothing measurable.
3. **Plain Java on CheerpJ**, ~1–40× HotSpot, is the floor after that.

### Instance shadows, through the same stubs

The second stub reads the object's shadow the way Robolectric's `GET_SHADOW` filter does
(`ShadowedObject.$$robo$getData()`, cast to the shadow class) and calls the shadow method with
`invokevirtual`, so a subclass's shadow still wins. 24 instance shadows went direct; 13 sites stay
on `invokedynamic`, named in the bench reply. Most of them are adapted handles (`View.invalidate`,
`View.requestLayout`, `View.draw`, `CloseGuard.open/close`, …). The rest have a shadow whose
signature differs (`Choreographer.doFrame`, `ViewRootImpl.draw`, `Bitmap.setGainmap`) or a static
shadow standing in for an instance method (`ActivityThread.currentActivityThread`).

| warm median | + static shadows | **+ instance shadows** |
|---|---|---|
| re-mount summary | 115 ms | **~105 ms** |
| tap Add | 153 ms | **~163 ms** |
| re-mount controls | 170 ms | **~165 ms** |

Those differences are noise. Instance shadows are a few calls a frame, not the cost. A warm tap is now
about 39 ms of Compose running as plain Java, about 14 ms of settling, and about 79 ms of capture.
44 ms of the capture is the wasm raster (`nSyncAndDrawFrame`). Gate: 0 of 30,976 pixels differ.

### What the direct-call patches give up (why they are browser-only)

They live in `web/patches/` and only the staged browser classpath has them. On HotSpot the
`invokedynamic` chain already compiles to a direct call, so the rewrite would only add boot time.
They also drop three guarantees, harmless for a renderer that is one long test:

- **SwitchPoint invalidation.** Each decision is cached in a static field forever. Robolectric
  re-binds call sites when the shadow map changes between test classes, so in an ordinary suite a
  later class would keep the first class's shadow.
- **One sandbox.** `MotuDirect` (never acquired) holds one `ready` flag and one stub table for
  every sandbox. A second SDK in the same JVM could overwrite the first sandbox's stub plans.
- **`cleanStackTraces`.** Stack traces show the `$$motu$` frames.

Decorated handles (`@Filter`s, interceptors) are recognised and keep `invokedynamic`. Each stub sits
in the package and loader of what it calls, so nothing relies on CheerpJ skipping access checks.

### The boot: 52.7 s → 39.8 s

Measured with `?boot&watchdog=2`, a Chrome CPU profile and the network log (2026-12-14). The boot is
CPU-bound in CheerpJ: after the first 8 s the main thread is almost never idle. Its JIT is cheap
(24,000 compiles, 1.25 s of `eval`). What costs is running a lot of Java for the first time.

| Milestone (READY) | before | − BouncyCastle | − runtime class fix |
|---|---|---|---|
| JUnit started | 5.7 s | 6.6 s | 7.2 s |
| `JNI_OnLoad` done | 24.4 s | 15.5 s | 15.1 s |
| test instance created | 37.6 s | 30.2 s | 26.8 s |
| test body entered | 48.3 s | 42.0 s | 36.9 s |
| **renderer ready** | **52.7 s** | **44.9 s** | **39.8 s** |

- **BouncyCastle, 14 s.** Robolectric's `AndroidTestEnvironment.<clinit>` builds a
  `BouncyCastleProvider` and installs it in case a test uses crypto. Built cold on CheerpJ, it takes
  14 s; a second one takes 0.2 s. The browser patches replace it with an empty provider named "BC"
  (`web/patches/org/bouncycastle/…`).
- **MotuClassFix at load time, ~6 s.** Staging now runs it once over the android-all jar on the
  desktop JDK (`web/tools/MotuPrefix.java`, 40 s, cached in `build/android-all-prefixed/`). The
  sandbox loader skips classes read from a jar marked `META-INF/MOTU-PREFIXED`. `MOTU_NO_PREFIX=1`
  stages the original jar. The jar grows from 207 to 225 MB.

What is left of the ~40 s: about 3,800 sandbox classes read from jars (5.3 s), defined (3.0 s) and
fixed (1.6 s, the androidx/Compose classes that do not come from android-all). The rest is
first-time execution of Robolectric's setup, the Activity launch and Compose.

### The screen: the app's own arrangement, one frame

Until now each island was its own composition and its own canvas: the region declared no arrangement,
so the lagoon showed one frame per slot. `MainActivity`'s arrangement is now its own composable,
`CounterScreen(controls, summary)`, and the region declares it:

```ts
root: nativeRoot({ platform: 'android', target: 'dev.example.hello.CounterScreenKt.CounterScreen' }),
slots: { controls: 'controls', summary: 'summary' },
```

- **Core:** a root may be an element root (`elementRoot`). The lagoon renders its custom element with
  each island in a child marked `data-motu-root-slot="<prop>"`. `slots`, `when`/`unless` and
  `exclusive` apply unchanged. `<X.Root>` on a page refuses one, since a native app has no web page.
- **Protocol:** `mount` takes `screen: {root, param}`. The renderer composes the root once at the
  window's size (360×640 dp, 720×1280 px), with each island in its place. Every reply for a placed
  slot carries the whole screen as its frame, plus `at` and `places`: where each placed slot sits,
  since one slot growing moves the others. A renderer shows one screen or one frame per slot, never
  both.
- **`@motujs/native-islands`:** `<motu-native-screen>` draws the device (a plain bezel: lagoon chrome) and the
  frame. Each island keeps its readable layer of text and buttons at its place, so `expectRender` and
  `click: 'Add'` work unchanged.
- **The spike page** shows the same phone; `?slots` gives the per-slot view, which the gate compares.

What shows outside the islands is the app's: `Surface` wraps the column in its own colour and the
window background fills the rest, as on a device.

**Open: the frame after a tap shows a ripple that never finishes.** The renderer's clock moves only when
it moves it, and the frame after a tap keeps a lighter, speckled button. A fresh screen at count 1 has a
solid one; the frames differ only over the button. None of these brought it to rest: advancing Compose's
clock 1 s, idling Robolectric's main looper 1 s, or drawing frames in between. The likely cause is the
ripple's hwui render-thread animation, which none of those clocks drive. Not fixed; the attempts were
reverted, since they tripled the cost of a tap.

## How it runs

```
Java (CheerpJ)  ──native call──▶  motu_jni.mjs dispatcher  ──▶  wasm (libandroid_runtime)
      ▲                                                               │
      └──── MotuJni.java (reflection) ◀── await ── JNIEnv in C ◀───────┘  (upcalls: JSPI)
```

- **`packages/android-browser/aosp-wasm/jni/motu_jni.c` + `motu_jni.mjs`: a JNIEnv/JavaVM.**
  - Every JNI entry the runtime uses calls JS, and JS does the reflection through `MotuJni.java`.
  - Local, global and weak references are handle tables.
  - `RegisterNatives` fills CheerpJ's `natives` object with one function per short name. That function
    picks the overload by arity and JS types, opens a local frame, converts the return, and rethrows a
    pending exception.
  - Method calls from wasm into Java are suspending imports (JSPI). Natives are entered through
    `WebAssembly.promising`.
- **`web/patches/org/robolectric/nativeruntime/DefaultNativeRuntimeLoader.java`**: a copy of
  Robolectric's loader. Under `-Dmotu.wasm=true` it does four things:
  - It copies the fonts into `/files/`. That is CheerpJ's only mount with real directories, and the
    runtime scans a font directory.
  - It points ICU at a data file the page has written into the module's MEMFS.
  - It calls `MotuNativeWasm.load` instead of `System.load`.
  - It runs the same post-load steps as the original.
- **A single-threaded hwui.** `ThreadBase`'s work queue runs inline on the caller (the RenderThread and
  `CommonPool` patches).
- **`web/stage.mjs`** copies the module, the Roboto fonts from `nativeruntime-dist-compat` and ICU's
  `icudt75l.dat` from android-all. Open the page with `?native`. Add `?natives` to log every Java→native
  call, `?trace` to log every bridge call, `?profile` for the per-step breakdown above, `?png`
  for PNG frames instead of the canvas, `?nosync` to send every native through JSPI, and
  `?nodirect` to enter every framework method through `invokedynamic`.

## How it is built

`packages/android-browser/aosp-wasm/`:

- `bp.py` reads Blueprint: every `Android.bp` in the tree, `defaults` resolved, and the `target`
  branches a host build takes.
- `build.py` writes a `build.ninja` for emcc from those declarations. It covers the dependency closure
  of `libandroid_runtime`, per-module sources and flags, exported include dirs, Soong's global includes,
  and generated aconfig flag headers (every flag false). The closure is 1,753 objects in 42 archives.
- `link.sh` links them with the bridge into `motu_native.{mjs,wasm}`. It takes only the archives the
  current `build.ninja` produces, because a stale archive from an earlier checkout linked silently and
  cost a day.
- `fetch.sh` shallow-clones the sources into `build/aosp/`.

### Which AOSP: r1, plus five r36 files

android-all 15 is built from `ALR1.240830.041`, an internal build from August 2024, not from the
latest 15.0 tag. The JNI signatures follow it. For example, `RenderNode.callPositionChanged2` takes
8 ints in android-all and 10 in `android-15.0.0_r36`. A newer tag therefore links fine and fails at
`RegisterNatives`. The sources are `android-15.0.0_r1`, the nearest public tag.

r1's host bootstrap is layoutlib's, though. Robolectric's hooks (`use_base_native_hostruntime`,
`method_binding_format`, `graphics_native_classes`) came later. They are backported from r36 in
`packages/android-browser/aosp-wasm/backport/`: `HostRuntime.cpp`, `LayoutlibLoader.cpp`, `jni_wrappers.h`,
`graphics_jni_helpers.h` and `libnativehelper_jvm`. r1's `libnativehelper_lazy` dlopens a JVM, which
wasm cannot do.

### What emcc needs differently from a glibc host

All of it is kept in one place:

- **`motu_stubs/`** holds these replacements:
  - headers: `sys/cdefs.h`, capability types, and a C++ prelude for includes that newer libc++ no
    longer pulls in;
  - epoll/eventfd that fail with ENOSYS;
  - tracing_perfetto as no-ops;
  - flag headers;
  - `runtime_dropped.cpp`: registrations for pruned subsystems (input, binder, TFLite, the Rust FFI).
    A call into one of those fails at the call, never silently.
- **`patches/`** holds replacement sources. Each one is small and marked `MOTU_WASM`:
  - `HostRuntime` and `LayoutlibLoader` skip a class this build has no natives for, and say so;
  - ImageReader's natives are registered under Robolectric's renamed binding;
  - `ANativeWindow_fromSurface` is linked directly instead of looked up with `dlsym`;
  - ImageReader drops its gralloc and fence calls;
  - minikin's hyphenator takes its C++ path, not Rust;
  - `eglplatform.h` avoids X11's macros;
  - `1UL << 32` becomes `1ULL`;
  - the inline `ThreadBase`/RenderThread/CommonPool.

## What was not obvious

Each item cost at least one dead end. Each is now handled where the list says.

1. **JSPI and C++ exceptions.** Emscripten's JS exception handling routes every call that might throw
   through `invoke_*` imports. Under JSPI those imports become suspending, so global constructors died
   with a `SuspendError`. The fix is `-fwasm-exceptions` and `-sSUPPORT_LONGJMP=wasm`, everywhere.
2. **`__linux__` gates the registration map.** CursorWindow, SQLite, AssetManager, ApkAssets and
   Hyphenator register only on Linux hosts. The database natives are dropped on the Java side. The
   others are compiled in explicitly.
3. **A task posted while the queue drains.** `runSync` posts a task and waits on its future. With the
   queue run inline and guarded against re-entry, a task posted *during* a drain was never run, and the
   tab froze in `HardwareRenderer.nSetName`. The drain now loops until nothing new was posted. It was
   found by logging every Java→native call (`?natives`).
4. **Java 17 encapsulation.** JNI ignores access checks, and `setAccessible` on `FileDescriptor.fd` or
   `Buffer.address` throws. The bridge falls back to `sun.misc.Unsafe` for fields it cannot open.
   Nothing in the framework has to be widened.
5. **Typed arrays as `Object` arguments.** CheerpJ accepts a typed array only where the Java parameter
   is a primitive array. An `Object[]` of arguments for `Method.invoke` has to be built in Java, with
   typed setters per element kind. `NewXxxArray` allocates in Java for the same reason.
6. **Natives cannot block.** Java runs on the main thread. Any wait in native code (a future, a
   condition) is a frozen tab, never a deadlock you can inspect.

## What remains open

- **The ~45 s cold boot** is Spike A's, not the native module's. Spike A lists what could shrink it.
- **Per-crossing cost.** Natives proved not to call back are now synchronous: 28% of a warm request
  is in natives, down from 40%. The next step is resolving `env->X` calls by table offset, so a
  native that only touches arrays or strings qualifies too.
- **ICU at 28 MB.** Only a few locales and break iterators are needed.
- **Hyphenation data** is not shipped. `Hyphenator.init` runs against an empty directory, so text that
  would hyphenate renders without it.
- **CheerpJ's licence** is unchanged from Spike A.

## Reproduce

```sh
cd packages/android-browser
aosp-wasm/fetch.sh build/aosp                         # AOSP r1 (~1.5 GB)
python3 -I aosp-wasm/build.py build/aosp build/wasm-native && ninja -C build/wasm-native
aosp-wasm/link.sh build/wasm-native build/native-out
cd ../..
PATH=<a JDK 17>/bin:$PATH MOTU_APP_ROOT=examples/android-hello node packages/android-browser/stage.mjs
MOTU_APP_ROOT=examples/android-hello node packages/android-browser/serve.mjs   # http://127.0.0.1:8790/?native
```

For a debuggable module: `MOTU_LINK_FLAGS="-O0 --profiling-funcs -sASSERTIONS=1" link.sh …`.
