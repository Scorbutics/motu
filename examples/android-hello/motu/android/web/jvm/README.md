# The browser JVM

The renderer's page (`../index.html`) runs Robolectric and the app on a JVM compiled for the browser.
Today that JVM is [CheerpJ](https://cheerpj.com/) by Leaning Technologies, loaded from its CDN. It is
credited ("Built with CheerpJ") on the page and on the lagoon's phone bezel. The lagoon doesn't name the
JVM: it shows the credit the page declares (`motuNrpCredit`, from `credit` in the module below).

## What depends on CheerpJ, and what replacing it means

1. **Starting the JVM: `cheerpj.mjs`.** This covers the loader, init options, runtime preload ranges
   (`cheerpj-preload.json`), adding a file to its memory, running a main class, and the credit. The page
   imports this module and no CheerpJ global. A replacement is a sibling module with the same exports
   (`name`, `credit`, `start`, `addFile`, `runMain`).
2. **The page's natives** (`PageBridge`, `MotuProgress`, `MotuBootClasses` in `../index.html`) use JNI
   names, and CheerpJ's convention of JS natives that take its library handle first. A JVM that runs JNI
   natives as wasm or as JS would need a small wrapper there.
3. **The JNI bridge for the native graphics: `../native/jni/motu_jni.mjs`.** This is a JNIEnv written in
   JS on CheerpJ's library API, for `libandroid_runtime` compiled to wasm. A JVM whose JNI is native to
   wasm (OpenJDK Zero built with Emscripten) would link `motu_jni.c` against the real JNI instead. This
   file would then go away, not be ported.
4. **Workarounds for CheerpJ.** These are patches to Robolectric and others under `../patches/`
   (`MotuClassFix`, `RoboCallSite`, `MotuDirect`, `SandboxClassLoader`), plus the minimal reproductions
   in `../cheerpj-bugs/`. They work around CheerpJ's bytecode and invokedynamic gaps. On another JVM they
   are either unneeded or harmless.

Nothing else (stage, publish, the lagoon, the renderer's protocol) knows which JVM runs.

## Licence

The Community licence covers loading from the CDN with the credit, for:

- non-commercial open source;
- personal use;
- software published under your own name, including paid software from a one-person company.

Two things need a paid licence (Small Business or Enterprise) or an agreement with Leaning Technologies:

- bundling or self-hosting the runtime, which counts as redistribution;
- a company of more than one person selling support, hosting or a paid edition.

See https://cheerpj.com/licensing/.
