// motu: the browser JVM, as the renderer's page uses it. CheerpJ (Leaning Technologies) today, behind the
// five things the page asks of a JVM: start it with properties and natives, put a file in its memory, run a
// main class, a credit to show. Everything CheerpJ-specific about STARTING the JVM is in this file: its
// loader's address, its init options, its runtime's preload ranges, its file and run calls. To try another
// JVM (OpenJDK Zero on WebAssembly, say), write a sibling module with the same exports and import that one
// from index.html. What is CheerpJ-shaped beyond this file is listed in ./README.md.
//
// Licence: CheerpJ is loaded from Leaning Technologies' CDN, never bundled or self-hosted (that would be
// redistribution, which CheerpJ licenses separately), and its Community licence asks for the credit below
// in the application. See https://cheerpj.com/licensing/.

const LOADER = 'https://cjrtnc.leaningtech.com/5.0/loader.js';

export const name = 'CheerpJ';
/** What the page shows, and passes to the lagoon to show on the phone's bezel. */
export const credit = { text: 'Built with CheerpJ', href: 'https://cheerpj.com/' };

// The loader starts downloading the moment this module is imported, as the <script> in <head> used to.
const loaded = new Promise((resolve, reject) => {
  if (globalThis.cheerpjInit) return resolve();
  const s = document.createElement('script');
  s.src = LOADER;
  s.onload = () => resolve();
  s.onerror = () => reject(new Error(`could not load ${name} from ${LOADER}`));
  document.head.append(s);
});

// CheerpJ's own runtime (its JDK, from its CDN) in the ranges a boot reads, recorded with
// `cjGetRuntimeResources()` after one: fetched at once and in parallel, not one range at a time.
const runtimeRanges = fetch(new URL('./cheerpj-preload.json', import.meta.url))
  .then((r) => (r.ok ? r.json() : {}), () => ({}));

/**
 * Starts the JVM. `properties` are `-Dkey=value` strings; `natives` maps JNI names (`Java_pkg_Class_method`)
 * to JS functions, looked up at each native's first call (so entries added later still count); CheerpJ
 * passes its library handle as the first argument. `preload` maps a served path to the byte ranges a
 * boot reads from it.
 */
export async function start({ javaVersion = 17, properties = [], natives = {}, preload = {} } = {}) {
  await loaded;
  const preloadResources = { ...(await runtimeRanges), ...preload };
  await globalThis.cheerpjInit({ version: javaVersion, status: 'none', preloadResources, javaProperties: properties, natives });
}

/** A file in the JVM's memory, readable at `path` (CheerpJ: under /str/). */
export function addFile(path, bytes) {
  globalThis.cheerpOSAddStringFile(path, bytes);
}

/** Runs `mainClass` with `classpath` (served paths, CheerpJ: under /app/). Resolves to its exit code. */
export function runMain(mainClass, classpath) {
  return globalThis.cheerpjRunMain(mainClass, classpath.join(':'));
}
