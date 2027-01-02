# Where motu's Android runtime and the lab live — a layout proposal

Status: **done** (2026-12-17), with the differences listed in "What was done" at the end. Decisions: the
in-browser (CheerpJ) renderer is kept as an isolated, experimental package; apps reach `@motujs/android`
through their `motu/node_modules` (a Gradle plugin later); `packages/native` and `packages/adapters`
were renamed in this pass; `Device.kt` and the native islands' `index.ts` were split in this pass.

## What is wrong today

**1. motu's Android runtime lives inside an example app.** `examples/android-hello/motu/android/` holds
about 30,000 lines that are motu, not the app:

| Folder | Files | Lines | What it is |
|---|---|---|---|
| `src/dev/motu/android/` | 37 | 8,600 | the renderer: Robolectric sandbox, NRP, app mode, device, live surface, media, lab hook |
| `native/` | 34 | 7,000 | the host native layer: AOSP's bionic linker (loader), motu's NDK (libandroid, liblog, EGL, AAudio, OpenSL…), stand-ins, FFmpeg media |
| `web/` | 67 | 14,600 | the in-browser renderer: CheerpJ loader, Robolectric patches, AOSP graphics compiled to wasm, stage/serve |
| `motu.gradle`, `run-renderer.sh`, `device/` | 3 | 370 | how an app plugs the renderer in |

What belongs to android-hello is three things: `app/Providers.kt` (its theme), `lab/` (its lab), and
`motu/` around them (config, islands, lagoon). The second example proves the point:
`examples/android-legacy/app/build.gradle` does `apply from: '../../android-hello/motu/android/motu.gradle'`,
and its `run-renderer.sh` calls android-hello's. Other references to the path: `scripts/android-gate.mjs`,
`deploy/oracle/renderer-tunnel.sh`, `pnpm-workspace.yaml`, two lagoon configs, `packages/native`'s hint text,
four proposals, the lab-build skill.

**2. The renderer's own tests run inside every app's tests.** `MediaTest.kt`, `NdkProbeTest.kt` and
`OriginsTest.kt` sit in the renderer's source folder, which `motu.gradle` adds to the APP's unit-test
source set. So `./gradlew testDebugUnitTest` in any app compiles them and reports them, skipped or run
(`Assume` on native/FFmpeg). Same for the dev benches `Bench.kt` and `FrameBench.kt`. (`MotuRenderer`
itself is a `@Test` by design: the renderer is a test that serves; that stays.)

**3. Two "native" and two "adapter" meanings.**
- `motu/android/native/` = the host NDK layer; `motu/android/web/native/` = AOSP compiled to wasm;
  `packages/native/` = the browser-side NRP client (the `<motu-native-…>` elements in the lagoon).
- `packages/adapters/` = host frameworks (Next, Vite, AngularJS); the lab calls its Ruby/Kotlin/JS
  in-product libraries "adapters" too (`packages/lab/{ruby,kotlin}`, `MOTU_LAB_ADAPTERS`).

**4. The lab is spread in four places, with one Android piece in the example.**
`packages/lab` (protocol, judge, client, probe, Ruby and Kotlin adapters), the CLI (`commands/lab.mjs`,
`commands/lab-console.mjs`, `src/lagoon-lab-flows.mjs`, `commands/verify/region-flows.mjs`),
`packages/react/src/lagoon-lab.ts` (the web lagoon as adapter #1), and android-hello's `Lab.kt` plus a
block of `motu.gradle`. And two copies of one job: `lab console`'s `appendFlow` inserts into
`export const flows = {…}` with a string- and comment-aware scan; `lagoon try --keep` inserts before the
last `];` it finds. A fresh agent also had to read `Lab.kt` and `AppMode.kt` to write an Android lab
(findings 1–3 of the 2026-12-17 run).

**5. CLI source layout drifted.** `packages/cli/src/` has `commands/` and `lib/`, plus seven loose files
at its root (`lagoon-lab-flows.mjs`, `playwright-lagoon.mjs`, `lagoon-build.mjs`, `lagoon-dev.mjs`,
`runtime-harness.mjs`, the alias loaders). `packages/native/src/index.ts` is one 2,711-line file.

**6. Android and the lab have no reference docs.** `docs/01…15` do not describe the renderer, NRP, app
mode, native libraries or the lab; all of it is in proposals (2,640 lines across four), written as spikes.

## Proposed layout

```
packages/android/                      @motujs/android — motu's Android runtime (Kotlin, C, Gradle)
  motu.gradle                          what an app applies (finds everything relative to itself, as today)
  run-renderer.sh                      MOTU_APP_ROOT = the app; no default app
  renderer/                            → today's src/ minus the browser and the tests
    dev/motu/android/…                 MotuRenderer, Transport, WebSocketTransport, Protocol, Islands, ViewIslands,
                                       Values, Semantics, ViewSemantics, AppMode, Device, Display, Finger, Keyboard,
                                       KeyMap, Windows, SystemBars, LiveSurface, LiveStream, WindowRenderer,
                                       Vp9Encoder, LiveAudio, Media*, TimedAudioTrack, SurfaceLayers, Ndk,
                                       NativeLibs, NativeCoverage, AndroidLibraries, ProcessEnv
  lab/                                 compiled only under MOTU_LAB: Lab.kt + the support class (below)
  bench/                               Bench, FrameBench: compiled only when asked (-Pmotu.bench)
  ndk/                                 → today's native/ (loader, NDK layer, stand-ins, media.c, probe/)
  device/                              AndroidManifest.xml for instrumented runs
  test/                                MediaTest, NdkProbeTest, OriginsTest — run by motu's CI against an
                                       example app, never in an app's own test task
  THIRD_PARTY_NOTICES.md               the host loader's part

packages/android-browser/              EXPERIMENTAL — the in-browser renderer (CheerpJ + AOSP → wasm)
  README.md                            status: experimental, not kept green by renderer changes; why kept
  jvm/  patches/  tools/  cheerpj-bugs/  bench/  index.html  stage.mjs  serve.mjs  record-boot.mjs
  aosp-wasm/                           → today's web/native/ (fetch, build, link, patches, backport, gl, jni)
  page/                                PageTransport + PageBridge (moved out of the renderer, see the seam)
  THIRD_PARTY_NOTICES.md               the wasm image's part (AOSP, Skia, ICU, HarfBuzz…) and CheerpJ

packages/lab/
  src/                                 protocol, judge, client, probe, evidence writer (shared, below)
  adapters/js|ruby|kotlin/             the in-product adapters (MOTU_LAB_ADAPTERS points here)

examples/android-hello/                the app, and only its own motu side:
  motu/android/app/Providers.kt   motu/android/lab/   motu/{motu.config.json, roots/, src/}
examples/android-legacy/               the same shape; applies @motujs/android, not android-hello
```

How an app finds `@motujs/android`: its `motu/` folder already has a `package.json` (it is in the pnpm
workspace), so `apply(from = "../motu/node_modules/@motujs/android/motu.gradle")`. Outside the
workspace that is the npm install a project already does for the CLI. A Gradle plugin on a Maven
repository is the later, nicer form; not in this pass.

### The seam to the browser renderer

The renderer keeps ONE interface for "a page hosts this JVM", instead of ~25 lines that name
`PageBridge`/`pageTransport`/`MotuDirect`:
- `Transport` gains an optional `page: PageHost?` (frame hand-off, marks, `liveOnCanvas`, boot notice).
  `PageTransport` implements it, in `packages/android-browser/page/`, compiled only into the browser stage.
- The renderer's `if (pageTransport) …` branches become `transport.page?.…` (raw frames, the GL canvas,
  "stream/audio need a socket client").
- The `MotuDirect` reflection becomes a generic "sandbox ready" hook list the browser stage registers into.

The CLI's in-browser publish (`lib/native-web.mjs`, `lagoon publish`'s native-web branch) is opt-in
(`--native-web`), and the default lagoon offers the server renderer. The `motu_native.wasm` licence
obligations move with the package.

### The lab, on Android

`packages/android/lab/` gets a support class so an app's lab is only handlers: it builds the `MotuLab`,
listens, forwards `frame()`, turns `LabRefused` into `Refuse`, and gives the app `type(text, into)` that
settles (finding 3) and a `node(role, state)` picker (the chip/checkbox case). The skill then names it.

### The CLI

- `commands/lab/` (`index`, `try`, `check`, `probe`, `console`), the loose `src/*.mjs` into `lib/` or a
  `lagoon/` folder.
- ONE evidence writer in `packages/lab` (the string/comment-aware one), used by `lab console`'s keep and
  `lagoon try --keep`.

## Order — each step leaves everything green

0. **Before moving anything**: the public renderer (8787) runs from the android-hello working tree and
   the Oracle tunnel script names that path. Agree a window to stop and restart it on the new path.
1. **Renderer tests and benches out of the app's source set** — small, independent; verified by an
   app's `testDebugUnitTest` no longer listing them, and the tests still running in motu's own task.
2. **`packages/android`** by `git mv` (history kept); both examples apply it; android-legacy no longer
   reaches into android-hello; scripts, tunnel, workspace, configs updated. Verified: both apps' unit
   tests, a renderer per app with a region check, `scripts/android-gate.mjs`, the CLI suite, the
   android-hello lab check.
3. **`packages/android-browser`** + the `PageHost` seam + opt-in publish + split notices. Verified: the
   server renderer unchanged (step 2's checks); the browser stage built and booted ONCE if the AOSP
   wasm build is still cached, otherwise said not re-verified (its experimental contract).
4. **The lab**: adapters under `packages/lab/adapters/`, the Android support class, the shared evidence
   writer, the CLI `lab/` folder; naming in docs ("product adapters" vs "host adapters").
5. **Docs**: `docs/16-android.md` and `docs/17-lab.md` as reference; the four proposals get a status line
   and stay as history.
6. **The fresh agent's findings** (judge warning, matchers, probe on Gradle, CLI usage, defaults), in
   their new homes; then a fresh-agent re-run.

## What was done (2026-12-17)

Everything above, in that order, with these differences from the plan:

- **Benches stay in the renderer.** `Bench.kt` and `FrameBench.kt` answer NRP `bench` messages, so they
  are part of the protocol, not a separate source set.
- **The renames happened now.** `packages/native` became `packages/native-islands` (`@motujs/native-islands`)
  and `packages/adapters/{next,angularjs,vite}` became `packages/frameworks/…` (`@motujs/next`,
  `@motujs/angularjs`). The lockfile kept every resolved version.
- **The splits happened now.** `Device.kt` became a facade over `DevicePermissions`, `DeviceApps`,
  `DeviceSensors`, `DeviceLocation`, `DevicePower`, `DeviceClipboard` and `DeviceWitnesses`. The native
  islands' `index.ts` became `protocol`, `renderers`, `client`, `screen`, `mount` and `island`, layered in
  that order with no import cycles, and with type-only names imported as types (the dev server
  transpiles each file alone).
- **The in-browser renderer refused an app with native libraries.** It no longer does: it translates them or does without,
  and the lagoon says which (docs/16-android.md).
- **The Android lab support class is `AppLab`** (`packages/android/lab/`): `tap`, `type` (settling),
  `back`, `screen`, `toast`. The `node(role, state)` picker was not built.
- **The CLI:** `commands/lab/{index,console}.mjs`; `src/lagoon/{build,dev,lab-flows,playwright,runtime-harness}.mjs`;
  `src/loader/` for the node loaders; `lib/evidence-writer.mjs` shared by both `keep`s.
- **Found on the way:** the lagoon's Vite alias still named `@motujs/native`, so the lagoon had been
  using the native islands' stale `dist/` since the rename; the CLI's native-inputs fingerprint skipped
  a renderer reached through a `node_modules` link; and the Kotlin incremental compiler dropped a class
  across the move (a clean compile restores it).

