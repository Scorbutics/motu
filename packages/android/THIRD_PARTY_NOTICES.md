# Third-party notices — @motujs/android

motu is MIT-licensed (`LICENSE` at the repository root). This file lists the third-party code motu's
Android runtime (this package) **fetches, patches, compiles or runs**, and under which terms.
None of it is stored in this repository except the patches named below; every component is fetched
from its own project at a pinned revision, and its full licence texts arrive with its sources. The
licences below are as each project declares them (its `LICENSE`/`COPYING`/`NOTICE`, AOSP's `METADATA`
and `MODULE_LICENSE_*` files) — read those texts for the terms themselves.

## What reaches whom

| Artefact | Built from | Where it goes |
| --- | --- | --- |
| the native loader (`ndk/loader.sh`) | AOSP's bionic linker, as libhybris carries it | built and used on the developer's machine |
| the renderer (a Gradle test) | Robolectric, android-all, the app's AndroidX/Compose/Kotlin dependencies | runs on the developer's machine |
| media decoding (`ndk/media.c`) | the machine's own FFmpeg libraries, with FFmpeg's headers | the host's FFmpeg; motu ships none |

Nothing here leaves the machine it is built on.

## Patches stored in this package

- `ndk/loader/linker.patch` — modifies the bionic linker (BSD-2-Clause / Apache-2.0, below). The patch
  is distributed under the terms of the files it changes.

## The native loader

- **bionic linker**, from libhybris `hybris/common/q` at commit `7079712a42ea2754adf747e70c6cc75764c8596e`
  (https://github.com/libhybris/libhybris). Copyright The Android Open Source Project. Its files are
  under **BSD-2-Clause** or **Apache-2.0**, each as its header states. Nothing else of libhybris is built.

## Run, not shipped

- **Robolectric** (MIT) and its **android-all** jar (Apache-2.0), resolved by Gradle for the renderer.
- The example app's **AndroidX / Jetpack Compose / Kotlin** dependencies (Apache-2.0), resolved by Gradle.
- **FFmpeg** (LGPL-2.1-or-later; GPL-2.0-or-later when built with its GPL parts, as distributions do):
  the machine's own libraries are linked dynamically; `ndk/ffmpeg.sh` fetches only the headers of the
  same release, from ffmpeg.org. motu ships no FFmpeg.

## When this list changes

Adding a component to `loader.sh` or the renderer's dependencies adds a row here. Before it lands,
check its licence in its own sources.
