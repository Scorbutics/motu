# @motujs/ios-kmp — a Kotlin Multiplatform app's Kotlin, under its SwiftUI, on Linux

An iOS app made with Kotlin Multiplatform is SwiftUI over a framework Kotlin/Native builds from the shared
module. motu draws the SwiftUI on Linux; this builds the rest there, from the module's own sources, so the app's
Swift says `import shared` and finds what it finds on iOS. Nothing is written by hand for the app.

```
commonMain + iosMain ──┬── Kotlin/Native (linuxX64) ──────────────> libmotu_kmp.so ─┐
                       └── the KSP processor ── C exports in Kotlin ─────^          │
                                            └── motu_kmp.h, shared.swift ───────────┴──> the Swift module `shared`
```

- `motu-kmp.gradle`: the one line the shared module applies. Adds the Linux target, only with `-Pmotu.kmp`.
- `processor/`: reads the module's public API and writes its bridge: names and shapes are those of Kotlin's own
  Objective-C export (`KotlinInt`, `doCopy`, `shared` for objects…), `@NativeCoroutines` included.
- `runtime/`: what every bridge stands on: handles, strings, collections, errors.
- `linux-libs/`: dependencies their authors do not publish for Linux, compiled from their published sources
  (checked by SHA-256) and a few `actual`s (Napier).
- `build.sh`: all of it. `--test` also runs the module's own common and iOS tests in the Linux build.

```sh
packages/ios-kmp/build.sh --project <the Gradle root> --module :shared --out <dir>
```

Example: `examples/kmp-wishapp/motu-ios`, the only app it has been tried on.

## In a browser (`--wasm`)

Kotlin/Native has no WebAssembly target any more, so for the browser the same sources are compiled by
**Kotlin/Wasm**, as a module of its own beside the app's Swift one (`packages/ios-wasm`):

```
the page's worker ─┬─ app.wasm (Swift)   imports the Kotlin's exports (`motu_kmp`), exports SQLite and its table
                   └─ kotlin/ (Kotlin)   calls SQLite and the Swift callbacks through `globalThis.motuKmp`
```

- `runtime-wasm/` stands for what Kotlin/Native brings: handles as numbers, strings in the Swift module's
  memory, and SQLDelight's native driver over SQLite compiled into the Swift module
  (`runtime-wasm/sqlite`, and SQLite's own source, fetched). Databases are in memory: a reload starts again.
- `wasm-module.mjs` shrinks the module and leaves out what the page cannot resolve (js-joda, which
  kotlinx-datetime names and an app without time zones never calls: it refuses an app that does).
- It needs a browser with WebAssembly GC: Chrome 119, Firefox 120, Safari 18.2, or later.
- The two modules' garbage is not collected across: a cycle through both stays until the page goes.

## What it needs of an app

- KSP applied in the shared module (its version is read from `gradle/libs.versions.toml`).
- `iosMain` free of Apple's frameworks (`platform.UIKit`, `platform.Foundation`…): Kotlin/Native has their
  bindings for Apple targets only. The compiler names what it cannot find.
- Its libraries published for `linuxX64`, or an entry in `linux-libs/`.

## What differs from the framework on iOS

- **It is a `linuxX64` build.** An iOS binary cannot run on Linux.
- What has no Swift counterpart yet is left out and listed with the reason in `skipped.txt`: functions
  taken as parameters and `Array`, so far. Types of other libraries are opaque.
- Of Kotlin's primitive arrays, `ByteArray`, `IntArray` and `FloatArray` have their class. The last two also take and give a
  Swift array at once (`KotlinFloatArray(values)`, `.values`), which Apple's framework does not.
- `KotlinInt` and its siblings are not `NSNumber`; Swift cannot implement a Kotlin interface.
- `--default-arguments` accepts calls that leave out trailing default arguments. Kotlin's own export refuses
  them: use it only for an app whose Swift does so.
- `Dispatchers.Main` does not exist on Kotlin/Native for Linux: code that uses it fails when it does.
