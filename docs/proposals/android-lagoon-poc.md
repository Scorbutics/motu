# Android lagoon — POC implementation plan

**Status (2026-12-17):** history. The reference is [16 — Android](../16-android.md); paths here predate the move
to `packages/android` and `packages/android-browser` where noted.

Companion to the design doc **"motu for Android: lagoon design plan"**
(https://claude.ai/artifact/LrvcPnX9HW9wLMuNxBoMUT). The design covers the full product. This plan
covers the smallest build that shows its main claim works. A Kotlin Compose island from a small example
app renders at a lagoon address from a JSON seed, with no emulator. A tap in the browser moves a key
in motu's store. A flow asserts on what a *second* native island then renders.

The example app is pure Kotlin + Compose: no NDK, no JNI and no `.so` of its own. Robolectric's native
graphics ships its own native runtime. That belongs to the renderer, not the app.

---

## 1. What the POC proves, and what it leaves out

| In the POC | Left for later milestones of the design |
| --- | --- |
| A stateless `@Composable` mounted by name from a JSON seed in a warm Robolectric sandbox | The `dev.motu.android` Gradle plugin (the POC uses a one-line `apply(from = …)` script) |
| NRP v0: `hello`/`ready` (`ready` names the app; `expect` refuses another), `mount`, `keys`, `input`, `settled`, `event`, `error` over one WebSocket | `device`, `intent`, `calls` messages |
| A `@motujs/native-islands` element: frame + semantics text + clickable semantics overlay | `motuManifest` and generated `contracts.native.generated.ts` (contracts are hand-written in TS) |
| Two islands, one key, one writer: `writes` / `bind` checked by the unchanged `motu check` | `host: "android"` in config/init (the POC runs as `host: "none"`, element mount path) |
| Island scenarios + one region flow that ends on the *other* island's render | Hilt wire, ViewModel channels, device fakes, device ledger |
| Determinism: same seed gives identical PNG and semantics; changed seed gives a different dump | Static publish, automated `removal-check --android`, Views/Fragments, iOS |
| Manual removal: delete `motu/`, drop one line, app still builds | The prior-art study as a milestone (the POC only timeboxes a skim of it, step 0) |

**Why no core change is needed.** The lagoon's element registry already takes
`CustomElementSpec = { tag, define(shared) }`, "self-registering for other renderers"
([bootstrap.ts:113-132](../../packages/react/src/bootstrap.ts#L113-L132)). Outside `"mount": "react"`, the
lagoon mounts every island as a custom element through `mountIsland`
([archipelago.ts:1821](../../packages/core/src/archipelago.ts#L1821)). `mountIsland` sets bound props on the
element and turns its `CustomEvent`s into `applyOutput` store writes. `defineIsland(tag, renderer, opts)`
([island.ts:325](../../packages/core/src/island.ts#L325)) takes any `IslandRenderer`, which is
`{ update(props), unmount() }`. So a native island is a `defineIsland` whose renderer talks to the
JVM instead of React. Store, ownership, seeds, addresses and flows all stay unchanged.

---

## 2. Shape

```
 browser (Vite lagoon, host "none")                     JVM (Gradle test task, Robolectric NATIVE graphics)
 ┌─────────────────────────────────────────┐            ┌────────────────────────────────────────────┐
 │ archipelago "counter"  (store: count)   │            │ MotuRenderer (JUnit "test" that blocks)    │
 │  slot controls → <x-counter-controls>   │◄──NRP/WS──►│  WebSocket thread ─► BlockingQueue ─►      │
 │  slot summary  → <x-count-summary>      │            │  test/main thread loop:                    │
 │   each = defineIsland + native renderer │            │   slots: Map<slot, @Composable () -> Unit> │
 │   paints PNG, writes semantics as DOM   │            │   setContent once { for slot: testTag box }│
 │   text, overlays clickable nodes        │            │   waitForIdle → capture + semantics → send │
 └─────────────────────────────────────────┘            └────────────────────────────────────────────┘
          ▲ flows click overlay text, expectRender reads DOM text          ▲ calls the app's own composables
```

Request path for a tap: the flow does `click: 'Add'` on an overlay node. The element sends `input{tap, node}`.
The renderer runs `performClick`, and the island's lambda is called. The renderer sends `event{onIncrement, detail}`,
then `settled`. The element dispatches `CustomEvent('increment')`, and `mountIsland` → `applyOutput` writes
`count`. The store pushes `count` to `<x-count-summary>`, which sends `keys`, then `settled`. The DOM text now reads
`Count: 1`, and `expectRender` matches it.

---

## 3. Layout on disk

```
examples/android-hello/                    ← a normal Android project, buildable without motu
  settings.gradle.kts, build.gradle.kts, gradle/ (wrapper, libs.versions.toml)
  app/build.gradle.kts                     ← the ONLY app edit: apply(from = "../motu/android/motu.gradle.kts")
  app/src/main/kotlin/dev/example/hello/
    MainActivity.kt                        ← host: holds `var count by remember`, arranges the two islands
    CounterControls.kt                     ← island: CounterControls(count: Int, label: String, onIncrement: (Int) -> Unit)
    CountSummary.kt                        ← island: CountSummary(count: Int)
motu/
  android/                                 ← everything JVM-side motu; deletable
    motu.gradle.kts                        ← adds src as a test source dir + testImplementation deps + task motuRenderer
    src/dev/motu/android/
      MotuRenderer.kt                      ← the blocking "test": sandbox, loop, slot host
      Protocol.kt                          ← NRP v0 messages (kotlinx.serialization or org.json)
      Islands.kt                           ← mount-by-name (reflection) + binder fallback table
      Semantics.kt                         ← semantics tree → text + node list with bounds
  motu.config.json  package.json  roots/lagoon/  src/archipelagos/counter/  src/islands/…
packages/native-islands/                           ← @motujs/native-islands: nativeElement(), NRP client
scripts/nrp-probe.mjs                      ← drives the renderer from text, no browser
```

The motu-side TS folder (`examples/android-hello/motu`) is added to `pnpm-workspace.yaml`, as
`host-app/motu` is today.

---

## 4. Steps

Each step ends on a check that can fail. Do steps 1–2 before touching anything on the motu side.
Step 2 is the **go/no-go gate**.

### Step 0 — Toolchain and timeboxed skim (½ day)

- The Android SDK is at `~/Android/Sdk`, and `ANDROID_HOME` is unset: set it, or write `sdk.dir` in
  `local.properties`. The system JDK is 25. Pin a Gradle **toolchain of JDK 21** (foojay auto-provisioning)
  for AGP and Robolectric, rather than relying on the system JDK.
- Spend at most 2 hours reading **Robolectric Simulator** (how it keeps a live sandbox and drives frames)
  and **compose-ai-tools**' preview harness (how it invokes composables by name). The output is a short
  note at the bottom of this file listing what was copied, the licence, and anything that changes step 2.

### Step 1 — Example app (½ day)

- `examples/android-hello`: current stable AGP, Kotlin and Compose BOM, `minSdk 26`, one
  `ComponentActivity`. Record the exact versions in `libs.versions.toml`.
- The two islands are **stateless**, with lambda outputs. `MainActivity` is the host: it holds the state
  and arranges them. Give the button `Text("Add")` and the summary `Text("Count: $count")`. Add
  `Modifier.testTag` only if text matching proves insufficient. Tags are an app edit, so avoid them.
- **Check:** `./gradlew :app:assembleDebug` passes on a tree that contains no `motu/` folder.

### Step 2 — Renderer spike, no browser (2–3 days) — GATE

`motu.gradle.kts` (applied by the app's one line):
- `android.sourceSets["test"].kotlin.srcDir("../motu/android/src")`, and
  `testOptions.unitTests.isIncludeAndroidResources = true`.
- `testImplementation`: Robolectric, `androidx.compose.ui:ui-test-junit4`, `ui-test-manifest` (debug),
  `org.java-websocket:Java-WebSocket`, a JSON library. Nothing is added to `implementation`.
- Task `motuRenderer`: runs `testDebugUnitTest --tests dev.motu.android.MotuRenderer`. It passes
  `motu.port` through as a system property, sets the test timeout to none, and streams stdout. Normal
  `test` runs exclude the class, so the app's own test suite never blocks.

`MotuRenderer.kt`:
- `@RunWith(AndroidJUnit4)`, `@GraphicsMode(NATIVE)`, `@LooperMode(PAUSED)`, `@Config(qualifiers = "w360dp-h640dp-xhdpi")`,
  and `createAndroidComposeRule<ComponentActivity>()`.
- `setContent` is called **once**. Its content iterates a `mutableStateMapOf<String, @Composable () -> Unit>`
  of slots, each in `Box(Modifier.testTag("motu-slot:$slot"))`. A `mount` replaces a slot's entry. Setting
  content once and re-aiming it is the "one page, re-aimed" rule.
- `mainClock.autoAdvance = false`. Time moves only when told to.
- WebSocket callbacks only enqueue. The test thread owns the loop: take a message, apply it,
  `waitForIdle()`, then send exactly **one** `settled` per request.
- `settled` carries `{seq, slot, png (base64 in v0), semantics: {text, nodes:[{id, text, role, bounds, clickable}]}}`.
  The capture is `onNodeWithTag("motu-slot:$slot").captureToImage()`. The semantics come from walking
  `fetchSemanticsNode()` for that slot's subtree.
- Prints `MOTU_RENDERER_READY port=<n>` when listening. The lagoon and the probe wait for that line.

`Islands.kt`, mounting by name:
- **First try reflection.** Use `getDeclaredComposableMethod` from `androidx.compose.runtime.reflect` on
  `dev.example.hello.CounterControlsKt`. Decode non-lambda params from the seed by declared Kotlin type (Int,
  String, Boolean, List, data classes via the JSON library). Build each function-type param as a
  `Function0..3` whose `invoke` emits `event{name = param name, detail = args}`.
- **Fallback, if reflection fails in the timebox (1 day):** a hand-written binder table in `Islands.kt`,
  `"CounterControls" to { seed, emit -> CounterControls(seed.int("count"), …, onIncrement = { emit("onIncrement", it) }) }`.
  It lives in `motu/`, so the app is untouched either way. Record which path won.

`scripts/nrp-probe.mjs` (Node, `ws`): `hello` → `mount` → print semantics text → `input tap "Add"` →
print the events and the next semantics.

**Gate checks (all must hold, or stop and rethink the renderer before step 3):**
1. Mounting `CounterControls{count:0}` gives semantics text containing `Add`, and `CountSummary{count:3}` gives `Count: 3`.
2. The same seed twice gives a byte-identical PNG (compare sha256) and identical semantics text.
3. A changed seed (`count:4`) gives a different dump. This shows the check can fail.
4. `input tap "Add"` gives `event{name:"onIncrement", detail:[1]}` and then exactly one `settled`.
5. Timings are recorded in the note: cold start to READY, and warm re-mount. Target: warm re-mount under 1 s.

### Step 3 — `@motujs/native-islands` (2 days)

`packages/native-islands/src/index.ts`:
- `nativeElement({ tag, platform: 'android', target, contract: { input, output } }): CustomElementSpec`.
  Its `define()` calls `defineIsland(tag, nativeRenderer(target), { contract, isolation: 'light' })`.
  `output` maps the Kotlin lambda param to the motu event name, for example `{ onIncrement: 'increment' }`.
- `nativeRenderer` keeps one shared WebSocket per page (URL from `import.meta.env.VITE_MOTU_NATIVE_URL`,
  default `ws://127.0.0.1:8787`). It allocates a slot id per element instance.
  - `update(props)` drops the function-valued props and sends `mount` (first time) or `keys` (after that).
    Sets `data-motu-pending` until the matching `settled` arrives.
  - On `settled`, it paints `<img>` and rebuilds an overlay: one absolutely positioned element per semantics node,
    at the node's bounds, carrying its text and role, `role="button"` when clickable. The text is real DOM
    text, so `expectRender`, `click: 'Add'` and Playwright text locators work with no new flow vocabulary.
    The overlay is transparent over the picture, so a person sees the frame and an agent reads the text.
  - A click on an overlay node sends `input{tap, node}`. On `event`, it dispatches `CustomEvent(outputName, {detail})`
    from the host element. `mountIsland` already turns that into the declared write.
  - On `error`, it renders the message in the frame and logs it with the exit-code semantics (1 = fix, 2 = retry).
- **Check:** a vitest unit test against a fake WebSocket server. Props become `mount` then `keys`, and an
  `event` becomes a `CustomEvent`. It must also fail when the output map names an unknown lambda.

### Step 4 — The motu project around it (1–2 days)

- `examples/android-hello/motu/motu.config.json`: `host: "none"`, the default element mount (no `"mount": "react"`),
  `isolation: "light"`, `removable: true`. Scaffold with `motu init --host none` and trim, rather than
  writing it by hand.
- Islands, as `src/islands/counter-controls/element.ts` and `count-summary/element.ts`:
  ```ts
  export const element = nativeElement({
    tag: 'x-counter-controls', platform: 'android',
    target: 'dev.example.hello.CounterControlsKt.CounterControls',
    contract: { input: ['count', 'label'], output: { onIncrement: 'increment' } },
  });
  ```
- Archipelago `counter`: slot `controls` writes `count` from `increment`, and slot `summary` binds `count`.
  Survey first (`island-locate`) and write the owners down, even for two islands.
- Evidence: `counter-controls.evidence.ts` and `count-summary.evidence.ts` (states `zero`, `many`), plus
  `counter.evidence.ts` with one flow: seed `count: 0`, `click: 'Add'`, then `expectRender: { summary: 'Count: 1' }`.
  The flow ends on the *other* island. The seeds stay small literals: a counter has no app fixtures to reuse.
- **Checks:**
  - `motu lagoon states` lists `counter` and both islands' states.
  - `motu lagoon try counter` shows `count` moving on the click.
  - `window.__motuLagoonState` on `/?region=counter&state=…` reports the state before any screenshot is trusted.
  - Declaring `count` in a second island's `writes` fails `motu check` (one writer per key, unchanged).
  - Changing the flow to expect `Count: 2` fails it (flow-mutation).

### Step 5 — Wire the lagoon to the renderer, then the scoped checks (1–2 days)

- The lagoon root's `vite.config` gets a small dev-only plugin. It spawns `./gradlew motuRenderer` from
  `examples/android-hello`, waits for `MOTU_RENDERER_READY`, then sets `VITE_MOTU_NATIVE_URL`. If the
  renderer never comes up, the plugin exits as **2**, could not run, never as a render failure.
- Run `motu check`, then `motu check --region counter` (scoped browser pass), then `motu integrate check`.
  Expect some verify checks to assume a React component source behind each island, such as `region-type`,
  the effects reconciliation and component-file lookups. Do not patch them in the POC. **List each one**,
  with its message and whether it should skip `nativeElement` islands or needs a native equivalent. That list
  is a POC deliverable and the input to design milestone 4.
- Confirm that the flow player waits for `data-motu-pending` to clear or retries `expectRender`.
  If it reads once, it reads a frame one round-trip early. Fix it in `@motujs/native-islands` first, by delaying the
  `CustomEvent` until the post-event `settled`. Touch the player only if that is not enough.

### Step 6 — Removal and handover (½ day)

- Removal, by hand for now: delete `examples/android-hello/motu/` and the `apply(from=…)` line. Then
  `./gradlew :app:assembleDebug :app:testDebugUnitTest` passes, and `git status` shows only those two changes.
- Handover: `motu lagoon serve --watch --detach`. The report ends with the URL,
  `/?region=counter&state=<flow state>`, and the timings note.
- Final look: a fresh agent gets only the state URLs and the question "does anything render what this app
  never uses?". It does not get this plan or the diff.

---

## 5. Definition of done

1. Gate checks 1–5 of step 2 pass, and the timings are recorded.
2. The `counter` region opens at a lagoon address in a desktop browser and on a phone on the LAN, with picture and text.
3. Tapping **Add** in the browser updates `Count:` in the other island, through motu's store.
4. `motu check` and `motu check --region counter` pass. The two deliberate mutations from step 4 make them fail.
5. The removal in step 6 leaves an app that builds and tests green.
6. Two notes are appended to this file: the reuse note from step 0 (reflection or binder, versions) and the
   list of checks from step 5 that assume React.

Rough total: **8–11 working days**, with the main uncertainty in step 2.

---

## 6. Risks specific to the POC

| Risk | Sign | Response |
| --- | --- | --- |
| NATIVE graphics does not capture Compose on this Linux/JDK combination | `captureToImage` throws, or comes back blank | Try the JDK 21 toolchain first. Otherwise ship semantics-only frames for the POC, since text is the primary output, and flag pixels as open |
| Pixel output varies between runs | Gate check 2 fails on PNG while semantics match | Pin fonts (bundled font in the test resources), disable animations, keep the clock paused. If it still varies, compare semantics only and log it |
| Gradle test harness kills or buffers the long-lived test | No READY line, or a timeout after N minutes | `testLogging.showStandardStreams`, `timeout = null`, `--no-daemon --console=plain`. Last resort: `JavaExec` on the test runtime classpath with `JUnitCore` |
| Reflection mount cannot build lambda or default params | `IllegalArgumentException` from `ComposableMethod.invoke` | Binder fallback (step 2). Record why for the design's mapper choice |
| Lagoon checks assume React islands | Verify errors unrelated to behaviour | Collect them (step 5) without patching. That list is the finding |
| Flow reads text before `settled` | Flaky `expectRender` | `data-motu-pending` + a delayed `CustomEvent` (step 5) |

---

## Gate result (step 2) — 2026-12-14: HOLDS

`node scripts/android-gate.mjs` → exit 0, 7/7 checks. Frames and dumps in
`examples/android-hello/motu/android/build/gate/`.

| Check | Result |
| --- | --- |
| 1a `CounterControls{count:0}` | `Text "0 taps"` / `Button "Add" [click]` |
| 1b `CountSummary{count:3}` | `Text "Count: 3"` |
| 2 same seed ×3 (remount, fresh slot) | PNG sha256 `fdf4e7a26b69…` all three, and the same hash across two separate renderer processes |
| 3 changed seed (`count:4`) | different PNG and text: the check can fail |
| 4 tap "Add" | one `event onIncrement [1]`, then exactly one `settled`, no strays |
| extra: seed missing a required param | `error` code 1 naming the parameter, no hang |
| 5 timings | warm re-mount median **20 ms** (max 65 ms); cold start to READY **7.0 s** with a warm Gradle daemon, 26.9 s including the first compile |

Frames are real Material 3 pixels (Robolectric NATIVE graphics), not placeholders.

### Notes from building it (step 0's note)

- **Mount path:** reflection won and the binder fallback was not needed. Names and types come from
  `kotlin-metadata-jvm` on the file facade, and the call goes through `Method.asComposableMethod()`
  (`androidx.compose.runtime.reflect`), where a `null` argument means "use the default".
- **Prior-art skim (step 0) was skipped.** The gate passed without it. It is still worth doing before step 3,
  for compose-ai-tools' semantics-first agent loop.
- **Versions:** AGP 9.4.1 (built-in Kotlin), Kotlin/Compose compiler plugin 2.5.0, Gradle 9.8.0, Compose BOM
  **2026.08.00**, compileSdk 37, targetSdk 35, Robolectric 4.18.1 at `@Config(sdk = [35])`, Java-WebSocket 1.6.0.
  BOM 2026.12.00 needs compileSdk 37.1, which is not installed here.
- **JDK:** the system JDK 21 is a runtime with no `javac`. The example now declares a Gradle Java toolchain
  (JDK 17, with the foojay resolver in `settings.gradle.kts`), so it builds on any machine with no local path.
  The gate was re-run on it and holds, with the same PNG hash.
- **Deviations from the plan:**
  - The script plugin is Groovy (`motu/android/motu.gradle`), because dynamic `android {}` access needs no
    plugin classpath in an `apply(from=…)` script.
  - AGP 9 compiles the extra sources only through `kotlin.srcDir`, not `java.srcDir`.
  - `ui-test-manifest` is `debugImplementation`: it reaches the debug APK, never release.
- **Settling:** a state write reaches Compose only after `Snapshot.sendApplyNotifications()`. The settle order is
  apply → idle → advance one frame → idle. Without that, the first mount answered before composing.
- **Not exercised yet:** the gate never feeds an event back as a key update (`keys`), never runs two islands
  through a store, and never meets a browser. That is steps 3–5.

---

## Steps 3–6 — 2026-12-14

**Result:** the `counter` region runs in the lagoon from the app's own Compose code. A tap on **Add**
in the browser moves `count` through motu's store, and the other island repaints. With the renderer up,
`motu archipelago verify counter --runtime` holds **12 checks** on the native region, including
`region-flow`, `wiring-live`, `null-island`, `ownership` and `writes-covered`. It still exits 1 on
`region-root`, a React assumption listed below.

| Definition of done | State |
| --- | --- |
| 1. Gate | holds (above) |
| 2. Region at a lagoon address, picture + text | yes, desktop browser. Phone on the LAN not tried: the renderer binds 127.0.0.1 |
| 3. Tap in the browser updates the other island | yes, `motu lagoon try counter "click Add" "click Add"`: `count` 0 → 1 → 2, both slots repaint |
| 4. Checks pass, mutations fail them | flows, wiring, null-island pass. A second writer of `count` fails `ownership`; a flow expecting `Count: 7` fails `region-flow`, naming `Count: 1`. Static `motu check` still exits 1 on the three React assumptions below |
| 5. Removal | without `motu/` and the `apply` line, `assembleDebug` and `testDebugUnitTest` pass; `app/src` never mentions motu |

### What was built

- `packages/native-islands` (`@motujs/native-islands`): `nativeElement({ tag, platform, target, contract })`, a
  self-registering element built on `defineIsland`. It runs the NRP client (one WebSocket per page) and
  paints the frame with the semantics tree as positioned DOM text (transparent over the picture), with
  clickable nodes as `<button>`s.
  - Inputs may carry `{ name, default }`: a motu-side default where the Kotlin parameter has none,
    taken from the host's starting state.
  - The island is marked `data-motu-pending` (+ `aria-busy`) until its frame for the current state is back.
- `examples/android-hello/motu/`: a `host: "none"` project with two `*.island.ts`, their evidence, and the
  `counter` archipelago (survey in its header). Region flows use `click`, `expect` and `expectRender` on the other island.
- Renderer: `density` in `settled`; replies to a closed client are dropped instead of killing the process;
  a closed client's slots are unmounted.

### Framework fixes this needed (general, not Android-specific)

All four were invisible to every existing check, because no `define`-only island had run on the React mount path.

1. `ArchipelagoProvider` never called a self-registering entry's `define()`, so the slot held an unknown,
   empty element (`react-island.tsx`).
2. `CustomElementIsland` listened only to `on` events, not `writes`: a writes-only island's event went
   nowhere. Now it uses `outputEvents(spec)`, like `mountIsland`.
3. `CustomElementIsland` was never registered as mounted, so the harness's `emit` and the lens saw an
   empty slot (`wiring-live`: "mounts no island under that slot").
4. Null islands did not apply to custom elements, so `null-island` reported the evidence as constraining
   nothing.

Plus, in the CLI:

- `wiringProbe` and `regionFlowCheck` were gated on the region having a web arrangement, although both
  run in the mountpoints view. A region with no web arrangement never had a flow run, and said nothing.
  No existing region in the repo is affected: each has a `root` or a `layout`.
- The flow runner and `waitForStableRender` wait for `[data-motu-pending]` to clear before reading a slot.
- `@motujs/native-islands` was added to the lagoon's source aliases.

`pnpm typecheck` passes, and the CLI suite passes (222/222).

### Checks that assume a React host (listed, not patched, as planned)

| Check | Message | Native equivalent |
| --- | --- | --- |
| island `component` | no island component at `src/ui/<kebab>/<Pascal>.tsx` | **done** (multi-activity port, below): `target` resolved to the Kotlin source, inputs and outputs held to its parameters |
| `generated` contracts | sync writes `input: []`, `output: {}` for define-only islands | read the contract from `nativeElement` (it is a literal), or from the manifest |
| `region-root` | no `root` | the host composable (`MainActivity`'s content) as `root`, its island calls as `slots` |
| integration `composed` | no `createRegion(...)` in the host | **done** (below): an Activity calls the root, fills each place with its island, passes each routed callback |
| `lagoon-render` (warning) | no arrangement | a native region view: the host composable rendered whole by the renderer |
| `flow-mutation` (skip) | a `click` stimulus is not mutated | a gap for `click` on any host, not only native |

### Seen along the way

- A tap's frame lands one round trip after the key moves. Before `data-motu-pending`, `lagoon try`
  showed the keys right and the screen one step behind.
- Running any other `testDebugUnitTest` while the renderer runs shares its test-results directory, and
  Gradle fails at the end. The renderer should get its own `Test` task (the plugin's `motuRenderer`).
- `motu lagoon serve` announces itself to the shared host at `motu.bulgarelli.dev`. A native island there
  shows the "renderer not reachable" box, because the renderer is local. That is the design's "hosted
  renderer" question.

### Native code (design section added 2026-12-14)

Out of scope for this POC (the next one). One constraint already holds: the renderer keeps **one warm
sandbox per process**, so an app's native library would load in exactly one class loader, as the design
requires.

### Final look (fresh agent, given only the state URLs and the app's Kotlin sources)

`__motuLagoonState.ok` was true on all 8 states it opened, and in each one the page text matched the picture.

- **Fixed:** an island scenario rendered the button as "Count again", a label the app never uses (its host
  never passes `label`). The scenario is gone, and so is `label` as a declared input: the host does not
  decide it.
- **Cosmetic, kept:** the mountpoints view frames the two islands in separate boxes, while on the
  device they share one `Surface`. That is the missing native region view (table above).

`@motujs/native-islands` is now in `scripts/build-packages.mjs`, so its `dist` is built like the others.

## The multi-activity app — 2026-12-14

The example is now an app with three Activities, using Android's own mechanisms:
- **Counter** (`MainActivity`) counts, and keeps the count, the step and every total in
  `SharedPreferences`.
- **Settings** is opened for a result (an Activity Result contract). Save answers
  `setResult(RESULT_OK)` and `finish()`; the system Back answers cancelled. The counter shows a
  `Toast`.
- **History** is opened with the totals in its `Intent` extras.
- **Share** is an implicit `ACTION_SEND`, in a chooser.
- Strings and plurals are resources.

The app has its own Robolectric tests (`app/src/test`, 8 tests).

### Regions: one per Activity, navigation not declared

| Region | Root | Islands | Keys |
| --- | --- | --- | --- |
| `counter` | `CounterScreen` | controls, summary, actions | `count` (controls writes it), `step` (host-fed: Settings' result) |
| `settings` | `SettingsScreen` | picker | `step` (picker writes it); `save` routes to no key |
| `history` | `HistoryScreen` | history | `totals` (host-fed: the Intent) |

Where an output leads (another Activity, a result, the share sheet) is not in any declaration. It is
the app's, and the renderer's **app mode** runs it. NRP `app {action: launch | tap | back | state}`
starts the real Activities in the sandbox:
- what the app starts is read back from Robolectric's instrumentation;
- an Intent that resolves to one of the app's Activities creates that Activity with the app's own
  Intent;
- a finishing Activity's result goes to the Activity that asked (`receiveResult`), and the one below
  restarts;
- an Intent that leaves the app, and every Toast, are reported in `happened`.

While the app runs, `live` and `tick` draw its top Activity's window. The spike page has `?app`, with a
Back button.

Measured on CheerpJ, through the whole journey:
- each step (a tap, an Activity starting or finishing) took 0.1–1.1 s;
- the first launch took 3.3 s, after the unchanged ~40 s boot;
- the browser gate still matches the desktop: 0 of 30,976 pixels differ.

### What running the real Activities found

The app drew the platform theme's ActionBar over its content. With targetSdk 35 the window is
edge-to-edge, so the ActionBar sat on top of the Compose content, and a tap on "Add" hit the bar. A
phone shows the same thing. The islands never showed it, because they are composed in the renderer's
own Activity.

The fix is in the app: a `NoActionBar` theme, and `safeDrawingPadding()` on each screen's column.

### Framework changes this needed

**In the renderer**
- **Parameter defaults are the function's own.** Compose's `ComposableMethod` passes the null that
  means "use the default" as the argument itself, and a primitive slot (`step: Int = 1`) refuses it.
  The renderer now calls the composable directly, setting its default mask, so the compiled default
  applies. Nothing restates the value.
- **List seeds.** `totals: List<Int>` is decoded from a JSON array, checked item by item.
- **Several arrangements at once.** The lagoon keeps more than one region view alive on a page, and
  the renderer used to refuse a second one. It now holds every screen, and the one-frame-per-slot
  view, composed, as a device holds Activities:
  - only the front one is laid out and drawn;
  - a request naming a slot brings its arrangement to the front.
- **Selection state reaches the page.** `Selected` and `ToggleableState` go out in the semantics,
  and @motujs/native-islands sets them as `aria-selected` / `aria-checked`, so a flow can assert
  `expectRender: { picker: '5 selected' }`.

**In @motujs/native-islands**
- An input with no value in the region (undefined, or null as a cleared key) is seeded with its
  declared default. A plain-name input is left out, so the composable's own default applies.

**In the static checks** (`packages/cli/src/lib/native-island.mjs`)
- A native island's component is its Kotlin function, read from source. Its declared inputs and
  outputs must be that function's parameters, and every callback must be a declared output.
- `integrate check` reads the app's Kotlin. For each native region it asks three questions:
  - **composed:** does an Activity call the root?
  - **placed:** does each place hold its island?
  - **read:** is each routed callback passed?

  Each was seen failing on a mutated `MainActivity`.

**On the browser stage**
- It now ships the symbols font Android falls back to after Roboto: the history's "→" drew as a box.

### Correction

`motu check` run from `examples/android-hello` (rather than its `motu/` folder) resolves the
repository's demo-app config and checks that project instead. The "26 islands, 6 regions" PASS seen
there earlier was the demo app's. Run from `motu/`, the native islands had been failing `component`
all along. They pass now.

### Open

- **Native islands get no browser pass of their own.** `island verify` returns after the static
  checks; they are driven inside their regions (`motu check --region`).
- **No flow can describe the app mode yet.** Flows describe regions. A journey across Activities
  is not yet something motu can assert on, only something the renderer can run.
- **The ripple is still CPU-shaded on CheerpJ** (~100 ms a frame while it plays): the WebGL step.

## The phone around the app, and an old app — 2026-12-16

### The device

What an app hands to the phone is drawn over the app screen in the phone's own words. The renderer
works out what to show from the Intent the app actually built and the rules Android applies to it
(`packages/android/renderer/dev/motu/android/Device.kt`). The page draws it (`packages/native-islands/src/device-ui.ts`).

- **The share sheet**: the chooser's title and the text, subject, recipients and HTML. It also shows
  each attachment with its size, whether it can be read, and a thumbnail. The apps listed are the
  installed stand-ins whose intent filters match. Exclusions, the initial targets and custom actions
  are applied. Picking an app opens it with the fields it received. The chooser's callback
  (`EXTRA_CHOSEN_COMPONENT`, and `ChooserResult` on 15) reaches the app. Back returns
  `RESULT_CANCELED`, as a real chooser does.
- **Permissions**: one dialog per group, using Android's question and options (Precise or
  Approximate for location). A second refusal becomes "don't ask again". A permission missing from
  the manifest is denied. On 12+, a request for FINE without COARSE is ignored.
- **Camera and picker**: the camera shows a test card, this computer's camera or a picture file. Its
  result is written to `EXTRA_OUTPUT` or returned as a `data` thumbnail. Picked files are served as
  `content://` streams.
- **Other apps** (Maps, a browser, the dialer, Settings…): the app is stopped and resumed around them,
  and a result is delivered on Back.
- **The Phone panel** has a knob for every service and a witness line saying what the app does with
  it:
  - permissions;
  - location: position, accuracy, provider, and who listens and how often;
  - motion: tilt, shake, light, proximity, and which sensors exist;
  - network: kind and metered;
  - battery;
  - clipboard;
  - notifications: channels, the shade, and why a notification was dropped;
  - vibration.
- **Errors Android would raise**, raised the same way:
  - `FileUriExposedException` for a `file://` stream;
  - `TransactionTooLargeException` over 1 MB;
  - `SecurityException` for `IMAGE_CAPTURE` when CAMERA is declared but not granted.

### An old app: Java, XML layouts, Fragments (`examples/android-legacy`)

Rooftop Inspect is an AppCompat app with no Compose. Its regions are declared with the same three
things as a Compose app's. Nothing is written twice.

- **A View or Fragment island** names the class, for example `com.example.inspect.TiltFragment`.
  Its API is read by reflection in the renderer (`ViewIslands.kt`) and from the Java source in the
  CLI (`native-island.mjs`):
  - **Inputs** are its public setters plus its static factory's parameters, by name. That needs
    `javac -parameters`, which `motu.gradle` adds.
  - **Outputs** are the methods of the listener interfaces its setters take. A proxy reports each
    call.

  A Fragment is added by a fragment manager owned by the renderer. It is inflated with AppCompat's
  inflater and the manifest's theme.
- **A layout root** is `com.example.inspect:layout/activity_inspection`. Its places are the
  containers the layout leaves empty for the Activity to fill. The rest of the layout (the battery
  banner, SUBMIT REPORT) is drawn from the same XML.
- **`integrate check`** reads two things in the Activity:
  - `setContentView(R.layout.…)`;
  - the fragment transactions (`.add(R.id.place, Fragment…)`) and the listener setters.
- **The app screen follows the region.** It recognises a layout when all of its places are on screen,
  and an observed Fragment that the Activity's fragment manager holds. The keys come from each
  Fragment's arguments Bundle, where its keys match the factory's parameter names.
- **The evidence data is the app's own.** The first launch's sites (`res/raw/todays_round.json`) and
  the office's checklist (`res/raw/checklist.json`) were Java literals. The app now reads them from
  those files, and the evidence imports the same files.

### Found along the way

- **Animated vector drawables run on the render thread.** That includes a CheckBox's tick and an
  AnimatedStateListDrawable's transitions. Under Robolectric they stop part-way, so a checked box
  showed half a tick. They are now forced onto the UI thread with the ripples (`softenRipples`), so
  the sandbox clock runs them to the end.
- **Robolectric never gives a window focus.** Compose draws no text cursor without it. The renderer
  now gives focus to the top window after every step (`syncFocus`).

### Limits

- A fresh launch is not a new process. It clears the app's stored data (see the comparison below),
  but an app's other statics survive it: a cache in a singleton keeps what it held.
- A video capture is cancelled, not recorded.
- `PhotosFragment`'s photos are handed to it by `addPhoto(Uri)`, not by a setter. They are not an
  input, and the region cannot be seeded with photos.
- When following the app, a key fed by a setter after the Fragment is built (`angle`,
  `checkInStatus`) is not reported. Only the Fragment's arguments are.
- A lagoon served from the project looks for its renderer on port 8787. Two apps' renderers on one
  computer therefore need `--native-server`, or one at a time.
- A View island shown alone gets the size the slot gives it, not the size the app's layout gives it.
  `TiltGaugeView`, which has no measure of its own, filled the frame where the app fixes it at
  96×64 dp. The fresh look caught this. The View is therefore shown only inside `TiltFragment`, which
  is where the app shows it.

## Against a real phone — 2026-12-16

Both apps were walked step by step in the lagoon and on an emulator, side by side: Android 16
(API 36), the user's `psdk_api36` AVD run read-only, its screen set to the renderer's 360×640 dp at
2× (`wm size 720x1280`, `wm density 320`). The emulator was driven over adb: `uiautomator dump`, `input`,
`emu geo fix`, `emu sensor set`, the notification shade. The old app took 17 steps: the list, an
inspection, the location dialog, waiting for a fix, check-in, a 30° tilt, the overflow menu, Map,
submitting, the notification permission, the shade, the share sheet, the camera. Settle took 4: the
group, adding an expense, balances, sharing the plan.

### What matches

- **The app's own screens, pixel for pixel**, in both apps: layouts, Fragments, Compose, text, colours,
  a disabled button, the tilt gauge.
- **What the app does**: checking in at the site's position, the toast, Map handing a `geo:` intent to
  another app, the notification's title and text ("Report saved", "Riverside Primary School — waiting
  to be sent"), "Waiting to send" in the list, the camera's output Uri coming back in `RESULT_OK`.

### What differed, and what was done

- **The share sheet drew a title no phone draws.** Since Android 10, a share (`ACTION_SEND`,
  `SEND_MULTIPLE`) ignores the chooser's `EXTRA_TITLE`. The phone heads the sheet "Sharing text" (or
  "Sharing image", "Sharing 3 files"), or uses the preview title set on the shared Intent. It shows the
  text, a "Copy text" action, and no subject. The lagoon showed the app's title and the subject.
  *Fixed:* the sheet is headed as Android heads it. The app's title and the subject stay listed under
  "What the app handed over", each marked as not shown. The phone's targets (Quick Share, Drive, Gmail,
  Messages, Bluetooth) are the installed apps; the lagoon's are stand-ins (Files, Mail, Messages).
- **The second permission request got no dialog.** After one answered dialog, the next
  `requestPermissions` (the notification permission at submit) was silently refused. The renderer had
  called `onRequestPermissionsResult` itself, which left the Activity's `mHasCurrentPermissionsRequest`
  set. *Fixed:* the answer goes through `dispatchRequestPermissionsResult`, as the system's does.
- **A fresh launch kept the app's database.** After a walk that submitted a report, a "fresh install"
  still listed it. Only `shared_prefs` were cleared, and the old app keeps its `SQLiteOpenHelper` open in
  a static. *Fixed:* a fresh launch closes every open database, deletes the app's databases, files and
  cache. The helper reopens and finds an empty database, as after an uninstall.
- **No system bars, so no insets.** The phone has a status bar and a gesture bar. Settle handles them
  (its content sits below the status bar). The old app does not: it targets SDK 35, so on Android 15+
  it is drawn edge to edge, and its content slides under the action bar, covering the title and the
  Offline banner. That is a real bug in the app, and the lagoon hid it because its phone had no bars.
  *Fixed:* while the app is in front, the display has Robolectric's own status bar and gestural
  navigation bar (`SystemUi`, 24 dp each, as on the emulator), and their insets reach every window
  through the window session. Android lays the apps out: Settle now matches the phone to the pixel,
  and the old app's content slides under its action bar as on the phone. Robolectric left out one part
  of the window manager's job, the `FLAG_SUPPRESS_SCRIM` on a gesture bar, so every window drew a faint
  band over its bottom 24 dp; the renderer marks it (`SystemBars.sync`). The page draws the bars over
  the frame: the status icons are dark only if the app asked (`APPEARANCE_LIGHT_STATUS_BARS`), so
  Settle's clock is white on white, as on the phone; network and battery come from the Phone panel.
  Islands shown alone get no bars.
- **The old app's edge-to-edge bug, fixed in the app.** Once the lagoon showed it, the app was fixed the
  way an AppCompat app going to SDK 35 is: AppCompat 1.5's own action bar takes the top inset without
  moving the content, so the app bar became a `Toolbar` in each layout (`NoActionBar` theme,
  `setSupportActionBar`), and `SystemBarInsets` pads it by the status bar (its green now reaches under
  the status bar, where the white icons are readable) and the content by the gesture bar and the
  keyboard (edge to edge, `adjustResize` no longer makes room for it). Checked on the emulator first,
  keyboard included, then in the lagoon: the 17 steps match again. A layout's places are now only its
  empty `FrameLayout`s: a `Toolbar` is empty in the file too, and fills itself when the app runs.
- **The phone's starting state.** The emulator boots in airplane mode, so the old app shows its Offline
  banner; the lagoon's phone starts online. The emulator always has a position (the default is
  Mountain View), so the app shows a distance at once; the lagoon's phone has none until it is moved.
  Accuracy differed by a metre. These are starting values, not behaviour; both are knobs.
- **System UI is drawn, not run.** The permission dialogs are the real cards on the phone (with the
  Precise / Approximate maps), and the camera is the real Camera2 app; the lagoon draws its own. What
  they hand the app is the same.

### The old app's own lagoon

Published as `rooftop-inspect` (`publishAs.slug` in its motu.config.json; `serve --watch` takes the same
name, so a local preview no longer shadows the hello lagoon's `latest/all`). Its renderer is the server
one, through the same tunnel as hello's: `deploy/oracle/renderer-router.mjs` (since replaced by the renderer hub, `motu renderer hub`) at the tunnel's end sends
`/__motu_renderer?app=rooftop-inspect` to the old app's renderer and everything else to hello's.

It has no in-browser renderer. `web/stage.mjs` and `web/record-boot.mjs` now stage another app that uses
the shared renderer (`MOTU_APP_ROOT`, as `run-renderer.sh` takes it), and the old app's build boots in
the browser JVM in about 75 s — then stops at its database: the browser runs Robolectric's LEGACY SQLite,
which needs a native library for the host CPU, and the WebAssembly runtime leaves Android's database
natives out (they are Linux-only in the registration map). Settle has no database, so it never met this.
Closing it means compiling SQLite and the `android_database_SQLite*` JNI into the WebAssembly runtime,
over a file system the Java side shares.

### Which app a renderer runs

Every renderer answers on 8787 on a person's computer, and both apps' renderers answer at the same
hosted path. Picking "This computer" in the old app's lagoon, with hello's renderer running, drew
hello's screens inside the old app's lagoon. Nothing in the protocol said which app a renderer runs.

- **The renderer says which app it runs.** `ready` carries `app`, the application's package (its
  `applicationId`). It also carries the request's `seq`. A `hello` with `expect` naming another app is
  answered with an error: "this renderer runs dev.example.hello, not com.example.inspect".
- **The page holds the renderer to its own app.** The lagoon build bakes in `__MOTU_NATIVE_APP__`, read
  from the application module of the Gradle build the declared renderer runs (`nativeAppId` in
  `lib/native-inputs.mjs`). Nothing is restated in motu's config. A page asks before it sends anything
  else, and mounts nothing until the answer is its own app. Another app's renderer is refused, and the
  phone says which app runs and how to start the right one. "This computer" keeps looking, and starts
  over when the renderer on 8787 is this app's: measured, the page drew Rooftop Inspect's sites by
  itself once the renderers were swapped. A renderer from before `app` is used with a console warning.
- **The CLI asks too.** `motu renderer` refuses with exit 1 when 8787 runs another app.
  `motu lagoon serve` warns. A runtime `motu check` stops before it drives anything, with exit 2
  (INCONCLUSIVE: the environment). Before, the old app's region check against hello's renderer failed
  12 flows as if the region were broken.

### Not covered

- The phone's own apps after a hand-off: Maps, Gmail. The lagoon stops at the intent it hands over.
- `uiautomator dump` is killed while Maps is in front, so the comparison force-stops Maps after that step.
