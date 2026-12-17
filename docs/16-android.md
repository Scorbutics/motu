# 16 — Android

motu renders an Android app's own screens in the lagoon, with no emulator. The app's Compose or View
code runs in a **renderer**: Robolectric's sandbox, started as a Gradle unit test that serves the
Native Renderer Protocol (NRP) on a WebSocket. The lagoon's native islands (`@motujs/native-islands`)
send it the region's keys and paint what comes back: a frame, plus the semantics tree as real DOM
text. A flow's `click: 'Add'` and `expectRender` therefore work on a native island exactly as they do
on a React one.

This page is the reference. The spikes and their measurements are in the proposals
([android-lagoon-poc](proposals/android-lagoon-poc.md) and the two `android-lagoon-*` pages that
follow it), kept as history.

## The pieces

| Where | Package | What it is |
|---|---|---|
| `packages/android/` | `@motujs/android` (private) | the runtime: `motu.gradle`, `run-renderer.sh`, the renderer (`renderer/`), the native layer (`ndk/`), the lab support (`lab/`), the renderer's own tests (`test/`) |
| `packages/native-islands/` | `@motujs/native-islands` | the browser side: `nativeElement`, `nativeRoot`, `nativeApp`, the NRP client, the device bezel |
| `packages/android-browser/` | `@motujs/android-browser` (private, **experimental**) | the renderer compiled to run in the viewer's browser (CheerpJ, plus AOSP graphics built to wasm) |
| `<app>/motu/android/` | the app's own | `run-renderer.sh` (three lines), `app/` (its providers and theme for the renderer), `lab/` (its lab) |

An app depends on the runtime through its `motu/` folder: `motu/package.json` lists `@motujs/android`
and the app's Gradle build applies it from there.

```kotlin
// app/build.gradle.kts
apply(from = "../motu/node_modules/@motujs/android/motu.gradle")
```

```sh
# motu/android/run-renderer.sh — the app's, so `motu renderer` finds it from lagoon.config.json
export MOTU_APP_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$(dirname "$0")/../node_modules/@motujs/android/run-renderer.sh" "$@"
```

`motu.gradle` adds the renderer to the app's **unit-test** source set, never to the app itself. A
release build contains none of it.

## Running the renderer

`motu renderer`, or the app's script directly, starts it and prints `MOTU_RENDERER_READY port=<n>`
once it accepts connections. Pages look for it on port 8787.

| Environment / property | Effect |
|---|---|
| `MOTU_RENDERER_PORT` | another port, so a second app's renderer can run beside the first. A check against it needs the same variable (the CLI's renderer lookup) and `VITE_MOTU_NATIVE_URL=ws://127.0.0.1:<port>` (the page's). |
| `MOTU_RENDERER_HOST=0.0.0.0` | serve on the LAN, e.g. for a lagoon opened on a phone |
| `MOTU_RENDERER_ORIGINS` | the only page origins allowed to drive it (unset: any page) |
| `-Pmotu.renderer.public=true` | for a renderer anyone can reach (a published lagoon's server): what only its operator may ask (`shutdown`, `bench`, `frames`) is refused, and each connection and stream is logged |
| `-Pmotu.phases=true` | per-request timing in the renderer's output |
| `-Pmotu.logcat=true` | the app's `android.util.Log` on the renderer's output |
| `-Pmotu.loader=<dir>` / `off` | which native loader to use (below) |

One renderer runs one app. A check whose page meets another app's renderer exits 2 and names both apps.

In `lagoon.config.json`, `native.renderer` points at the app's `run-renderer.sh`, `native.server` is
the path the lagoon host proxies to a public renderer, and `native.web` is the staged in-browser build.

## Islands, screens and the app

- **`nativeElement({ tag, contract, … })`**: one Composable, or one View, as an island. Its inputs
  arrive as NRP `mount` values and its declared outputs come back as events. It is declared like any
  island, so it can be placed in a region, given scenarios and flows, and checked by the same checks.
- **`nativeRoot` / `nativeApp`**: the app itself, behind a device bezel. Its real Activities run
  (`app launch`, `tap`, `back`), navigation and results are the app's own, and the region's islands
  follow the screen the app shows.

The bezel's knobs act on the **device**, never on the app's state. The device covers permissions,
location, sensors (pitch and roll, light, proximity, shake), network, battery, clipboard and which
other apps are installed. Each change reaches the app the way the system would deliver it. The
bezel also witnesses what the app did, in words: what it asked for, listened to, vibrated, copied,
notified and played. What the system shows over the app (the share sheet, a permission dialog, the
camera, a picker, "Open with") is drawn by the page, and the person's answer goes back to the app as
the system's answer. The implementation is `Device.kt` plus its parts: `DevicePermissions`,
`DeviceApps`, `DeviceSensors`, `DeviceLocation`, `DevicePower`, `DeviceClipboard`, `DeviceWitnesses`.

The messages themselves (`hello`, `mount`, `input`, `app`, `display`, `live`, `stream`, `audio`…) are
defined in `packages/android/renderer/dev/motu/android/Protocol.kt`.

## Native libraries

An app's `System.loadLibrary` loads its real `.so` files. The renderer finds a stand-in for each one,
and the stand-in has motu's loader (AOSP's bionic linker, fetched and built once into `~/.cache/motu`)
load the real library. The Android libraries it links against (libc, liblog, libandroid, EGL, AAudio,
OpenSL ES…) are answered by glibc and by motu's NDK layer in `ndk/`.

`./gradlew :app:motuNativeCoverage` reports which of the app's native symbols the layer answers. The
task exists only when named. `-Pmotu.apk=<apk, aab or folder>` examines another build, and
`-Pmotu.json=true` prints JSON.

## The in-browser renderer (experimental)

`packages/android-browser` runs the same renderer in the viewer's browser: CheerpJ for the JVM, and
AOSP's graphics compiled to wasm. Anyone can then open a published lagoon with no renderer process.
It is **experimental**. Renderer changes do not keep it green, its first start downloads the whole
runtime, and an app's own native libraries would need an arm64 emulation layer, which is too slow for
use today.

So the stage refuses such an app. `motuClasspath` lists the `.so` files in the merged APK, and
`stage.mjs` writes `unavailable.json` instead of a build when any is left. Left means after
`NEVER_LOADED`: libraries a dependency loads only below the renderer's API level, each with the reason
written beside it. A publish then shows "In this browser — not available" in the bezel, disabled, with
the reason as its tooltip. It is never left out silently. A person who chose that renderer before is
moved to the server renderer.

## What the app's own test task runs

`./gradlew testDebugUnitTest` in an app runs the app's tests and `MotuRenderer` (it skips itself
unless a renderer was asked for). The renderer's own tests (`MediaTest`, `NdkProbeTest`, `OriginsTest`)
run only with `-Pmotu.selftest=true`. Add `-Pmotu.native=true` to build the NDK probe that
`NdkProbeTest` needs.

## The lab, on Android

An app's lab is a class `dev.motu.android.MotuAppLab(LabHost)` in `motu/android/lab/`, compiled only
when motu starts the renderer with `MOTU_LAB` set. It extends `AppLab`
(`packages/android/lab/`), which already declares the following, all driven the way a person drives
the app:

- `tap {text}`, `type {text, into?}` (typed into the field labelled `into`, then settled) and `back`;
- the facts `screen` and `toast`;
- `launch(fresh)` and `app(action, params)` for the app's own states.

The app adds its states and the facts its own code computes:

```kotlin
class MotuAppLab(host: LabHost) : AppLab(host, product = "settle") {
    private val store get() = LedgerStore(ApplicationProvider.getApplicationContext())
    init {
        lab.state("fresh") { _, _ -> launch(fresh = true) }
        lab.fact("expenses", "int") { store.group.expenses.size }
        lab.reset { _ -> launch(fresh = true) }
        listen()
    }
}
```

```sh
motu lab check motu/android/lab/settle.evidence.mjs --spawn "./motu/android/run-renderer.sh" --tcp --timeout 900
```

The lab protocol, its evidence and its judge are in [17 — The lab](17-lab.md).
