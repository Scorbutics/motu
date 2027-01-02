// The native libraries (.so) of a staged app, and what an in-browser renderer does with each. None of them keeps the app
// out of the browser: a lagoon that carries some says so beside its phone.
//   translated   arm64 code turned into WebAssembly as it runs (WjASM with sowasm, native-libs/): slower than on a phone
//   notRun       this build loads no native code, or the app has no arm64 build of it: System.loadLibrary answers
//                UnsatisfiedLinkError, as on a phone that lacks it
//   setAside     never loaded at the API level the renderer runs, so there is nothing to say of it
"use strict";
const { spawnSync } = require("child_process");
const fs = require("fs"), path = require("path");

const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : []);

/**
 * Does a class on [classpath], outside the jars [own] excuses, name [what]? A class that uses another names it in its
 * constant pool, which is stored uncompressed in the class file: this looks for the bytes.
 */
function namedOutside(classpath, what, own) {
  for (const e of classpath) {
    if (own.test(e) || !fs.existsSync(e)) continue;
    if (fs.statSync(e).isDirectory()) {
      for (const f of fs.readdirSync(e, { recursive: true }).map(String)) if (f.endsWith(".class") && fs.readFileSync(path.join(e, f)).includes(what)) return true;
    } else if (e.endsWith(".jar")) {
      // unzip says 11 for a jar with no class, 1 for one with no entry at all (Firebase ships one): nothing named there.
      const r = spawnSync("unzip", ["-p", e, "*.class"], { maxBuffer: 1 << 30 });
      if (r.error || (r.status !== 0 && r.status !== 11 && !/zipfile is empty/.test(String(r.stderr)))) throw r.error ?? new Error(`unzip ${e}: ${r.stderr}`);
      if (r.stdout.includes(what)) return true;
    }
  }
  return false;
}

// Libraries a dependency loads only below the API level the renderer runs (android-all 15, API 35), with a Java path above
// it; or a library only one entry point of a dependency loads, when no class but that dependency's names it. DATASTORE:
// DataStore's own jars, as Maven names them or as the Android plugin transforms them (transformed/datastore-core/jars/
// classes.jar), and Firebase Sessions, which asks for the library, catches its absence, and makes an ordinary DataStore.
const DATASTORE = /[/]androidx[.]datastore[/]|[/]transformed[/](jetified-)?datastore-|[/]firebase-sessions-/;
const NEVER_LOADED = {
  "libandroidx.graphics.path.so": { why: "androidx.graphics:graphics-path (Compose) loads it only below API 34", holds: () => true },
  "libdatastore_shared_counter.so": {
    why: "androidx.datastore loads it only for a multi-process DataStore, which this app makes none of (Firebase Sessions does without)",
    holds: (classpath) => !namedOutside(classpath, "androidx/datastore/core/MultiProcess", DATASTORE),
  },
};

/**
 * What the APK ships, as motuClasspath listed it in [motuHome]/build: `loaded`, each { name, arm64 } (the path of its
 * arm64 build, null when there is none), and `setAside`, each { name, why }. Null when motuClasspath listed nothing.
 */
function shipped(motuHome, classpath) {
  const list = path.join(motuHome, "build/native-libraries.txt");
  if (!fs.existsSync(list)) return null;
  const arm64 = lines(path.join(motuHome, "build/native-libraries-arm64.txt"));
  const loaded = [], setAside = [];
  for (const name of lines(list)) {
    const never = NEVER_LOADED[name];
    if (never?.holds(classpath)) setAside.push({ name, why: never.why });
    else loaded.push({ name, arm64: arm64.find((p) => path.basename(p) === name) ?? null });
  }
  return { loaded, setAside };
}

/**
 * { translated, notRun } for the JVM options [props] a WjASM renderer was started with: a library is translated when the
 * JIT is on and it lies in a java.library.path folder, or when its translated module does (sowasm's lib<name>.so.wasm).
 */
function told(libraries, props) {
  const option = (k) => [...String(props ?? "").matchAll(new RegExp(`(?:^|\\s)-D${k.replace(/\./g, "\\.")}=(\\S+)`, "g"))].pop()?.[1];
  const dirs = (option("java.library.path") ?? "").split(":").filter(Boolean);
  const jit = option("sowasm.jit") === "on";
  const has = (name) => dirs.some((d) => (jit && fs.existsSync(path.join(d, name))) || fs.existsSync(path.join(d, `${name}.wasm`)));
  const names = libraries.map((l) => l.name);
  return { translated: names.filter(has), notRun: names.filter((n) => !has(n)) };
}

module.exports = { shipped, told };
