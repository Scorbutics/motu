# Third-party notices — @motujs/android-browser (experimental)

motu is MIT-licensed (`LICENSE` at the repository root). This file lists the third-party code the
in-browser renderer (this package) **fetches, patches, compiles or loads**, and under which terms.
None of it is stored in this repository except the patches named below; every component is fetched
from its own project at a pinned revision, and its full licence texts arrive with its sources. The
licences below are as each project declares them (its `LICENSE`/`COPYING`/`NOTICE`, AOSP's `METADATA`
and `MODULE_LICENSE_*` files) — read those texts for the terms themselves.

## What reaches whom

| Artefact | Built from | Where it goes |
| --- | --- | --- |
| `motu_native.wasm` (`aosp-wasm/`) | AOSP's host `libandroid_runtime` and its dependencies, compiled with emcc | **served to browsers** by the staged build (`serve.mjs`, a published lagoon), under `/native-gl` |
| the browser JVM | CheerpJ, by Leaning Technologies | **loaded by the browser from CheerpJ's CDN**; never bundled or self-hosted by motu |
| WjASM's `java.wasm` with Android's natives (`wjasm/link/`) | [WjASM](https://github.com/Scorbutics/WjASM) (OpenJDK, GPL-2.0-only) with `aosp-wasm/` built `--jvm` linked in | **served to browsers** by a lagoon staged with `wjasm/stage-web.js`; see WjASM's `LICENSES.md`, including its open point on linking Apache-2.0 natives into a GPL-2.0-only program |

`motu_native.wasm` is the artefact that leaves the machine (to whichever browser opens the staged
build), so its components' notices must travel with it wherever it is served.

## Patches stored in this package

- `aosp-wasm/patches/` — modify AOSP sources (Apache-2.0 unless the patched file says otherwise);
  distributed under the terms of the files they change.
- `patches/` — modify Robolectric's sources (MIT), for CheerpJ's bytecode gaps; under Robolectric's terms.
- `wjasm/robo/patches/`, `wjasm/robo/direct-patches/` (its `SandboxClassLoader.java`) — modify Robolectric's
  sources (MIT) for WjASM; under Robolectric's terms.

## CheerpJ

Loaded from its CDN under the **CheerpJ Community licence**, with the credit ("Built with CheerpJ") on the
page. That licence covers non-commercial open source, personal use, and software published under one's
own name; bundling or self-hosting the runtime, or a company of more than one person selling support,
hosting or a paid edition, needs a paid licence. See `jvm/README.md` and https://cheerpj.com/licensing/.

## Compiled into `motu_native.wasm`

Fetched by `aosp-wasm/fetch.sh` from https://android.googlesource.com at tag `android-15.0.0_r1`.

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
clones and is not in the build graph `aosp-wasm/build.py` generates.

## When this list changes

Adding a component to `aosp-wasm/fetch.sh` or the build graph adds a row here. Before it lands, check
its licence in its own sources: a copyleft component compiled into `motu_native.wasm` changes what
serving the staged build obliges.
