# Third-party notices

motu is MIT-licensed (`LICENSE`). The third-party code motu fetches, patches, compiles, runs or serves is
listed beside the package that does it:

- [`packages/android/THIRD_PARTY_NOTICES.md`](packages/android/THIRD_PARTY_NOTICES.md) — the Android
  runtime: AOSP's bionic linker (the native loader), Robolectric, FFmpeg (the host's own). Nothing of it
  leaves the developer's machine.
- [`packages/android-browser/THIRD_PARTY_NOTICES.md`](packages/android-browser/THIRD_PARTY_NOTICES.md) —
  the experimental in-browser renderer: `motu_native.wasm` (AOSP, Skia, ICU, HarfBuzz, FreeType… compiled
  to WebAssembly and **served to browsers**) and CheerpJ (loaded from its CDN).
- [`swift/linux-renderer/THIRD_PARTY_NOTICES.md`](swift/linux-renderer/THIRD_PARTY_NOTICES.md) — the Linux renderer's
  two files adapted from QuillUI (Apache License 2.0).

The JavaScript packages' npm dependencies carry their own licences in `node_modules`.
