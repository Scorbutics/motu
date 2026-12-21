# Native libraries of Android apps, on WjASM

WjASM (its `nativelib/`) translates arm64 `.so` files into WebAssembly modules that its `java.wasm` loads at
`System.loadLibrary`. It knows nothing of Android beyond bionic's ABI and EGL/OpenGL ES. What is Android lives here:

- `ndk/android.inc`: libandroid (assets, configuration, `ANativeWindow`, looper, sensors), answered by
  `dev.motu.android.Ndk` in the renderer. A WjASM runtime extension: `nativelib/jvm/link.sh` with
  `EXTENSIONS=ndk/android.inc` links it into `java.wasm` (`test/site.sh` does, into WjASM's `out/nl-android`).
  `ndk/imports.py` lists the names it answers, for WjASM's `translate.py --imports`.
- `ndk/opensles.inc`: libOpenSLES (an engine, an output mix, players fed by a buffer queue), motu's `packages/android/ndk/opensles.c`
  for the guest's LP64 layout, each player a stream of that folder's `audio.c` (linked in by `test/site.sh`). In a page the sound
  goes to the page's speaker: a ring in the program's memory, read by an AudioWorklet, with nothing on the page's main thread.
- `apk/translate_apk.py APP.apk OUT`: the APK's `lib/arm64-v8a/*.so` translated by [sowasm](https://github.com/Scorbutics/sowasm)'s `translate.py`
  (cached by content): `OUT/lib` is the folder for `java.library.path`.
- `lagoon/stage.sh APP READY`: an app's lagoon renderer, translated in the viewer's browser: `java.wasm` with sowasm's JIT
  (WjASM's `out/nl-android-jit`), a snapshot taken with the app's libraries loaded (READY, a composable that starts no thread),
  staged for `motu lagoon publish --native-web`. The app is staged first with `MOTU_NATIVE_LIBS=translate`
  (`../stage.mjs`), which copies its arm64 libraries to `build/web/lib`. Their imports are checked first against what the
  site's runtime answers (its `sowasm.provided`): one nothing answers stops the build, not the page (`IMPORTS=warn` to go on).
  `examples/psdk-engine` is published this way:
  ```sh
  (cd examples/psdk-engine && ./gradlew :app:motuClasspath && MOTU_APP_ROOT=$PWD MOTU_NATIVE_LIBS=translate node ../../packages/android-browser/stage.mjs)
  packages/android-browser/native-libs/lagoon/stage.sh examples/psdk-engine dev.example.psdk.EngineScreenKt.EngineReady
  (cd examples/psdk-engine/motu && motu lagoon publish --remote --slug psdk-engine --native-web $WJASM/out/web-lagoon-psdk-engine)
  ```
- `test/ndk.sh`: libandroid and libOpenSLES against stand-in classes, in a desktop JVM. `test/surface.sh`: a translated library drawing on
  a `SurfaceView` in the renderer. `test/psdk/`: a whole app's engine (see its README).

Every script finds WjASM through `WJASM` (default `~/dev/WjASM`) and sowasm through `SOWASM` (default WjASM's submodule,
`nativelib/sowasm`); their work files go to WjASM's `build/nativelib/c/`.

The frame checks (`test/surface.sh`, `test/psdk/surface.sh`) need a renderer from motu 8892bbd or later (a SurfaceView's
frames no longer tear): an app's unit-test classpath built since then, given as `CLASSPATH_FILE` (WjASM's `tools/env.js`).
With an older one, about one frame in a hundred mixes two of the library's frames and fails.
