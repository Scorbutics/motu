# Third-party notices

motu is MIT-licensed (`LICENSE`). This file lists the third-party code motu's Android runtime
(`examples/android-hello/motu/android/`) **fetches, patches, compiles or runs**, and under which terms.
None of it is stored in this repository except the patches named below; every component is fetched
from its own project at a pinned revision, and its full licence texts arrive with its sources. The
licences below are as each project declares them (its `LICENSE`/`COPYING`/`NOTICE`, AOSP's `METADATA`
and `MODULE_LICENSE_*` files) — read those texts for the terms themselves.

## What reaches whom

| Artefact | Built from | Where it goes |
| --- | --- | --- |
| the native loader (`native/loader.sh`) | AOSP's bionic linker, as libhybris carries it | built and used on the developer's machine |
| `motu_native.wasm` (`web/native/`) | AOSP's host `libandroid_runtime` and its dependencies, compiled with emcc | **served to browsers** by the Android web stage (`web/serve.mjs`, under `/native-gl`) |
| the renderer (a Gradle test) | Robolectric, android-all, the app's AndroidX/Compose/Kotlin dependencies | runs on the developer's machine |
| media decoding (`native/media.c`) | the machine's own FFmpeg libraries, with FFmpeg's headers | the host's FFmpeg; motu ships none |

`motu_native.wasm` is the one artefact that leaves the machine (to whichever browser opens the web
stage), so its components' notices must travel with it wherever it is served.

## Patches stored in this repository

- `examples/android-hello/motu/android/native/loader/linker.patch` — modifies the bionic linker
  (BSD-2-Clause / Apache-2.0, below). The patch is distributed under the terms of the files it changes.
- `examples/android-hello/motu/android/web/native/patches/` — modify AOSP sources (Apache-2.0 unless the
  patched file says otherwise); distributed under the terms of the files they change.

## The native loader

- **bionic linker**, from libhybris `hybris/common/q` at commit `7079712a42ea2754adf747e70c6cc75764c8596e`
  (https://github.com/libhybris/libhybris). Copyright The Android Open Source Project. Its files are
  under **BSD-2-Clause** or **Apache-2.0**, each as its header states. Nothing else of libhybris is built.

## Compiled into `motu_native.wasm`

Fetched by `web/native/fetch.sh` from https://android.googlesource.com at tag `android-15.0.0_r1`.

| Component | Licence (as declared) |
| --- | --- |
| `frameworks/base` (libandroid_runtime, hwui, androidfw), `frameworks/native`, `frameworks/av` (headers), `hardware/libhardware`, `system/core`, `system/libbase`, `system/logging`, `system/libziparchive`, `system/unwinding`, `system/incremental_delivery`, `system/server_configurable_flags`, `libnativehelper`, `frameworks/minikin`, `bionic` (headers) | Apache-2.0 (bionic's headers: BSD-style or Apache-2.0, as each file states) |
| `external/skia` | BSD-3-Clause |
| `external/icu` | Unicode License V3 |
| `external/harfbuzz_ng` | MIT ("Old MIT"); its GPL-licensed files are build tooling, not compiled |
| `external/freetype` | FreeType License (FTL), chosen from its FTL / GPL-2.0 dual licence |
| `external/libpng` | libpng License |
| `external/libjpeg-turbo` | IJG License and BSD-3-Clause |
| `external/webp` | BSD-3-Clause |
| `external/zlib` | zlib License |
| `external/expat` | MIT |
| `external/dng_sdk` | Adobe DNG SDK License |
| `external/piex`, `external/image_io`, `external/wuffs-mirror-release-c` | Apache-2.0 |
| `external/libultrahdr` | Apache-2.0 |
| `external/fmtlib` | MIT (with its optional exception) |
| `external/modp_b64` | BSD-3-Clause |
| `external/libcxx` | Apache-2.0 WITH LLVM-exception |
| `external/vulkan-headers` | Apache-2.0 / MIT |
| `external/googletest` | BSD-3-Clause (fetched for headers the sources include) |

Fetched but **not** compiled: `external/libexif` (LGPL-2.1). It is part of the source set `fetch.sh`
clones and is not in the build graph `web/native/build.py` generates.

## Run, not shipped

- **Robolectric** (MIT) and its **android-all** jar (Apache-2.0), resolved by Gradle for the renderer.
- The example app's **AndroidX / Jetpack Compose / Kotlin** dependencies (Apache-2.0), resolved by Gradle.
- **FFmpeg** (LGPL-2.1-or-later; GPL-2.0-or-later when built with its GPL parts, as distributions do):
  the machine's own libraries are linked dynamically; `native/ffmpeg.sh` fetches only the headers of the
  same release, from ffmpeg.org. motu ships no FFmpeg.

## When this list changes

Adding a component to `fetch.sh`, `loader.sh` or the build graph adds a row here. Before it lands,
check its licence in its own sources: a copyleft component compiled into `motu_native.wasm` changes
what serving the web stage obliges.
