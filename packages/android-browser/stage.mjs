#!/usr/bin/env node
// Stage the renderer for a BROWSER JVM (CheerpJ): a static directory a Range-capable server can serve
// as CheerpJ's /app/. Run `./gradlew :app:motuClasspath` first; needs a JDK (javac, jar) on PATH.
//
//   build/web/index.html            the page (boots the JVM, implements the NRP natives)
//   build/web/cp/NNN-<name>.jar     every classpath entry, class directories packed as jars
//   build/web/android-all/<jar>     Robolectric's Android framework (resolved offline from here)
//   build/web/res/                  the app's compiled resources, merged manifest, assets
//   build/web/cp/000-motu-config.jar  test_config.properties pointing at /app/res/…, plus the compiled
//                                     patches/ (FIRST on the path)
//   build/web/classpath.json        the CheerpJ classpath, in order
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
// The renderer's own folder (this motu/android): the browser patches, the tools, the WebAssembly runtime
// and the caches keyed by content, which every app using this renderer shares.
// This package's own caches (trimmed and prefixed jars, the wasm builds): shared by every app staged.
const BUILD = join(HERE, 'build');
// THE APP being staged, as `run-renderer.sh` takes it: MOTU_APP_ROOT names another app that applies this
// renderer (examples/android-legacy), whose own motu/android receives its classpath list (`motuHome` in
// motu.gradle), its recordings and its build/web. Unset, it is the app this folder belongs to.
if (!process.env.MOTU_APP_ROOT) { console.error('stage.mjs: set MOTU_APP_ROOT to the app to stage (its Gradle root)'); process.exit(2); }
const APP_ROOT = resolve(process.env.MOTU_APP_ROOT);
const APP = join(APP_ROOT, 'app');
// The app's motu side (`motuHome` in motu.gradle): beside its Gradle root, or where MOTU_HOME says.
const APP_MOTU = process.env.MOTU_HOME ? resolve(process.env.MOTU_HOME) : join(APP_ROOT, 'motu/android');
const OUT = join(APP_MOTU, 'build/web');
const cpFile = join(APP_MOTU, 'build/classpath.txt');
if (!existsSync(cpFile)) { console.error('no build/classpath.txt — run ./gradlew :app:motuClasspath'); process.exit(2); }

// An app that ships native libraries (.so) cannot run in a browser JVM: its native code is built for a CPU,
// not for WebAssembly. Nothing is staged then but the reason, which a publish carries to the phone's bezel
// (the in-browser renderer shown, unavailable, with why). Listed by motuClasspath, from the APK's own libs.
const libsFile = join(APP_MOTU, 'build/native-libraries.txt');
if (!existsSync(libsFile)) { console.error('no build/native-libraries.txt — run ./gradlew :app:motuClasspath again'); process.exit(2); }
// Set aside: libraries a dependency loads only below the API level the renderer runs (android-all 15, API
// 35), with a Java path above it — never loaded here, so they do not stop the app running in a browser.
// Or a library only one entry point of a dependency loads, when no class but that dependency's names it.
// The jars [DATASTORE] excuses: DataStore's own, as Maven names them or as the Android plugin transforms them
// (transformed/datastore-core/jars/classes.jar), and Firebase Sessions, which asks for the library, catches
// its absence, and makes an ordinary DataStore instead.
// Each one is named with why; anything else the APK ships counts.
const DATASTORE = /[/]androidx[.]datastore[/]|[/]transformed[/](jetified-)?datastore-|[/]firebase-sessions-/;
const NEVER_LOADED = {
  'libandroidx.graphics.path.so': 'androidx.graphics:graphics-path (Compose) loads it only below API 34',
  ...(namedOutside('androidx/datastore/core/MultiProcess', DATASTORE) ? {}
    : { 'libdatastore_shared_counter.so': 'androidx.datastore loads it only for a multi-process DataStore, which this app makes none of (Firebase Sessions does without)' }),
};
const shipped = readFileSync(libsFile, 'utf8').split('\n').filter(Boolean);
const nativeLibraries = shipped.filter((l) => !NEVER_LOADED[l]);
const setAside = shipped.filter((l) => NEVER_LOADED[l]);
if (setAside.length) console.log(`native libraries set aside (never loaded at the renderer's API level): ${setAside.map((l) => `${l} — ${NEVER_LOADED[l]}`).join('; ')}`);
// MOTU_NATIVE_LIBS=translate: staged anyway, for a JVM that translates arm64 libraries while it runs (WjASM with
// sowasm, native-libs/): their arm64 copies go to build/web/lib, the folder its java.library.path names.
const translated = process.env.MOTU_NATIVE_LIBS === 'translate';
if (nativeLibraries.length && translated) {
  const arm64File = join(APP_MOTU, 'build/native-libraries-arm64.txt');
  const arm64 = existsSync(arm64File) ? readFileSync(arm64File, 'utf8').split('\n').filter(Boolean) : [];
  const missing = nativeLibraries.filter((l) => !arm64.some((p) => basename(p) === l));
  if (missing.length) { console.error(`stage.mjs: no arm64 build of ${missing.join(', ')} (motuClasspath's native-libraries-arm64.txt)`); process.exit(2); }
  console.log(`native libraries, translated while they run: ${nativeLibraries.join(', ')}`);
}
if (nativeLibraries.length && !translated) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const reason = 'This renderer is not available because the app contains native libraries';
  writeFileSync(join(OUT, 'unavailable.json'), JSON.stringify({ reason, nativeLibraries, setAside }, null, 1) + '\n');
  console.log(`not staged: ${reason} (${nativeLibraries.join(', ')}). Wrote ${join(OUT, 'unavailable.json')}.`);
  process.exit(0);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'cp'), { recursive: true });
if (nativeLibraries.length) {
  mkdirSync(join(OUT, 'lib'), { recursive: true });
  for (const p of readFileSync(join(APP_MOTU, 'build/native-libraries-arm64.txt'), 'utf8').split('\n').filter(Boolean))
    if (!NEVER_LOADED[basename(p)]) cpSync(p, join(OUT, 'lib', basename(p)));
}
mkdirSync(join(OUT, 'res'), { recursive: true });
mkdirSync(join(OUT, 'android-all'), { recursive: true });

// What the browser never reads, left out of the jars it is served (and of a published lagoon). The
// native runtime's own data is the DESKTOP loader's: in a browser (DefaultNativeRuntimeLoader's
// motuLoadWasm) the library is aosp-wasm's wasm, the fonts and the ICU data are the copies staged
// under native/ below — read from the ORIGINAL jars — and nothing asks the classpath for them.
// Trimmed copies are cached under build/trimmed-jars/, keyed by the jar and the rule.
const TRIM = [
  // fonts/ 166 MB, native/ 67 MB (linux/mac/windows libraries), icu/ 26 MB, hyphen-data/ 2 MB: no classes.
  { jar: /^nativeruntime-dist-compat-.*\.jar$/, drop: ['fonts/*', 'native/*', 'icu/*', 'hyphen-data/*'] },
  // Robolectric's framework jar carries the same desktop libraries (80 MB) and ICU data (28 MB).
  { jar: /^android-all-instrumented-.*\.jar$/, drop: ['native/*', 'icu/*'] },
];
function trimmed(jar) {
  const rule = TRIM.find((r) => r.jar.test(basename(jar)));
  if (!rule || process.env.MOTU_NO_TRIM) return jar;
  const k = createHash('sha256').update(resolve(jar)).update(String(statSync(jar).size)).update(rule.drop.join(','));
  const out = join(BUILD, 'trimmed-jars', k.digest('hex').slice(0, 16), basename(jar));
  if (!existsSync(out)) {
    mkdirSync(dirname(out), { recursive: true });
    cpSync(jar, out + '.tmp', { dereference: true });
    // zip exits 12 when a pattern matches nothing: the rule is a no-op on this jar, not a failure.
    try { execFileSync('zip', ['-q', '-d', out + '.tmp', ...rule.drop]); } catch (e) { if (e.status !== 12) throw e; }
    renameSync(out + '.tmp', out);
  }
  return out;
}

// The same classes pack to the same bytes (entries dated, not timestamped): a restage keeps each jar's
// content address, so the browser's cache, a republish and the recorded boot ranges all still hold.
const SAME_BYTES = ['--date', '2010-01-01T00:00:02Z'];

const entries = readFileSync(cpFile, 'utf8').trim().split('\n');
const classpath = [];
let n = 1;
for (const entry of entries) {
  if (!existsSync(entry)) continue;
  const name = `${String(n++).padStart(3, '0')}-${basename(entry).replace(/\.jar$/, '')}.jar`;
  if (statSync(entry).isDirectory()) {
    // A class directory: CheerpJ's classpath takes jars, so pack it (stored, no compression).
    execFileSync('jar', ['--create', '--no-compress', ...SAME_BYTES, '--file', join(OUT, 'cp', name), '-C', entry, '.']);
  } else {
    symlinkSync(trimmed(entry), join(OUT, 'cp', name));
  }
  classpath.push(`/app/cp/${name}`);
}

// The app's resources, as AGP's unit-test config names them — but at /app/res/… for the browser.
const cfgDir = entries.find((e) => e.includes('unit_test_config_directory'));
const cfg = readFileSync(join(cfgDir, 'com/android/tools/test_config.properties'), 'utf8');
const prop = (k) => cfg.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1];
cpSync(join(APP, prop('android_resource_apk')), join(OUT, 'res/resources.ap_'));
cpSync(join(APP, prop('android_merged_manifest')), join(OUT, 'res/AndroidManifest.xml'));
const assets = join(APP, prop('android_merged_assets'));
mkdirSync(join(OUT, 'res/assets'), { recursive: true });
if (existsSync(assets)) cpSync(assets, join(OUT, 'res/assets'), { recursive: true });
const cfgOut = join(OUT, 'config-src/com/android/tools');
mkdirSync(cfgOut, { recursive: true });
writeFileSync(join(cfgOut, 'test_config.properties'),
  `android_custom_package=${prop('android_custom_package')}\n` +
  'android_merged_assets=/app/res/assets\n' +
  'android_merged_manifest=/app/res/AndroidManifest.xml\n' +
  'android_resource_apk=/app/res/resources.ap_\n');
// Browser-only patches (patches/): compiled against the real classpath, shadowing the originals
// because 000-motu-config.jar is first. See RoboCallSite.java for why.
const patches = execFileSync('find', [join(HERE, 'patches'), '-name', '*.java']).toString().trim().split('\n').filter(Boolean);
if (patches.length) {
  try {
    execFileSync('javac', ['--release', '11', '-nowarn', '-d', join(OUT, 'config-src'),
      '-cp', entries.filter((e) => existsSync(e)).join(':'), ...patches], { stdio: 'inherit' });
  } catch {
    console.error('patches/ did not compile (javac output above)');
    process.exit(1);
  }
}
execFileSync('jar', ['--create', '--no-compress', ...SAME_BYTES, '--file', join(OUT, 'cp/000-motu-config.jar'), '-C', join(OUT, 'config-src'), '.']);

// Robolectric's framework jar, resolved offline (robolectric.dependency.dir). Staged through
// MotuPrefix (tools/), which runs MotuClassFix over it here instead of in the browser at every
// boot; cached under build/android-all-prefixed/, keyed by the jar and the class-fix sources.
const m2 = join(homedir(), '.m2/repository/org/robolectric/android-all-instrumented');
const ver = execFileSync('ls', [m2]).toString().trim().split('\n').pop();
const allJar = `android-all-instrumented-${ver}.jar`;
const fixSources = ['MotuClassFix.java', 'MotuDirect.java', 'MotuNativeCount.java']
  .map((f) => readFileSync(join(HERE, 'patches/org/robolectric/internal/bytecode', f)));
const key = createHash('sha256').update(ver).update(readFileSync(join(HERE, 'tools/MotuPrefix.java')));
fixSources.forEach((b) => key.update(b));
const prefixedDir = join(BUILD, 'android-all-prefixed', key.digest('hex').slice(0, 16));
const prefixed = join(prefixedDir, allJar);
if (process.env.MOTU_NO_PREFIX) {
  symlinkSync(join(m2, ver, allJar), join(OUT, 'android-all', allJar));
} else {
  if (!existsSync(prefixed)) {
    rmSync(join(BUILD, 'android-all-prefixed'), { recursive: true, force: true });
    mkdirSync(prefixedDir, { recursive: true });
    const toolOut = join(OUT, 'prefix-tool');
    const cp = [join(OUT, 'config-src'), ...entries.filter((e) => existsSync(e))].join(':');
    execFileSync('javac', ['--release', '11', '-nowarn', '-d', toolOut, '-cp', cp, join(HERE, 'tools/MotuPrefix.java')], { stdio: 'inherit' });
    execFileSync('java', ['-cp', `${toolOut}:${cp}`, 'MotuPrefix', join(m2, ver, allJar), prefixed + '.tmp'], { stdio: 'inherit' });
    renameSync(prefixed + '.tmp', prefixed);
    rmSync(toolOut, { recursive: true });
  }
  symlinkSync(trimmed(prefixed), join(OUT, 'android-all', allJar));
}
// The boot class archive (patches/…/MotuBootClasses): the bytes the sandbox loader would define for every
// class a recorded boot loaded (build/boot-classes.txt, written by record-boot.mjs), packed from the
// jars just staged — so they are always this build's, whatever the list's age. No list, no archive.
const bootList = join(APP_MOTU, 'build/boot-classes.txt');
let bootClasses = null;
if (existsSync(bootList) && !process.env.MOTU_NO_BOOT_ARCHIVE) {
  const toolOut = join(OUT, 'boot-tool');
  const cp = [join(OUT, 'config-src'), ...entries.filter((e) => existsSync(e))].join(':');
  execFileSync('javac', ['--release', '11', '-nowarn', '-d', toolOut, '-cp', cp, join(HERE, 'tools/MotuBootArchive.java')], { stdio: 'inherit' });
  mkdirSync(join(OUT, 'boot'), { recursive: true });
  const jars = [join(OUT, 'android-all', allJar), join(OUT, 'cp/000-motu-config.jar'), ...classpath.map((p) => join(OUT, p.replace(/^\/app\//, '')))];
  execFileSync('java', ['-cp', `${toolOut}:${cp}`, 'MotuBootArchive', join(OUT, 'boot/boot-classes.bin'), bootList, ...jars], { stdio: 'inherit' });
  rmSync(toolOut, { recursive: true });
  bootClasses = 'boot/boot-classes.bin';
} else if (!existsSync(bootList)) {
  console.log('no boot class archive (build/boot-classes.txt is missing: MOTU_APP_ROOT=<app> node record-boot.mjs records it)');
}
rmSync(join(OUT, 'config-src'), { recursive: true });
classpath.unshift('/app/cp/000-motu-config.jar');

// Spike B — the native runtime as WebAssembly (aosp-wasm/: build.py, ninja, link.sh -> build/native-out),
// with what it reads: Roboto, the symbols fallback, and a fonts.xml naming only them (the frame needs
// sans-serif, and every font the full list names is a download and a Font$Builder round trip), and the ICU data from the
// android-all jar, which the page writes into the module's memory file system.
const nativeOut = join(BUILD, 'native-out');
let native = false;
// The same runtime linked with the live surface on WebGL2 (MOTU_GL=… link.sh -> build/native-out-gl),
// loaded by default on the pages that show the live view (?live, ?app; ?cpu opts out).
const nativeGl = join(BUILD, 'native-out-gl');
if (existsSync(join(nativeGl, 'motu_native.wasm'))) cpSync(nativeGl, join(OUT, 'native-gl'), { recursive: true });
// WjASM has those natives in its own engine: for it (MOTU_WJASM=1, wjasm/robo/lagoon.sh) only the data below.
const cheerpj = existsSync(join(nativeOut, 'motu_native.wasm'));
if (cheerpj || process.env.MOTU_WJASM === '1') {
  const nat = join(OUT, 'native');
  mkdirSync(join(nat, 'fonts'), { recursive: true });
  if (cheerpj) cpSync(nativeOut, nat, { recursive: true });
  cpSync(join(HERE, 'aosp-wasm/jni/motu_jni.mjs'), join(nat, 'motu_jni.mjs'));
  const gradle = join(homedir(), '.gradle/caches/modules-2/files-2.1/org.robolectric/nativeruntime-dist-compat');
  const dist = execFileSync('find', [gradle, '-name', 'nativeruntime-dist-compat-*.jar']).toString().trim().split('\n').pop();
  // Roboto has no arrows or symbols ("+5 → 6" in the app's history): the symbols font Android's own
  // fonts.xml falls back to after sans-serif, as the same unnamed fallback family.
  const SYMBOLS = 'NotoSansSymbols-Regular-Subsetted.ttf';
  execFileSync('unzip', ['-oqj', dist, 'fonts/Roboto-*.ttf', `fonts/${SYMBOLS}`, '-d', join(nat, 'fonts')]);
  // Emoji (9.4 MB) and CJK (18.7 MB) are fallbacks Android has and Roboto lacks. The loader copies every
  // font listed into the sandbox at boot, so they ship when the APP's text needs them — read from its
  // own string resources, every locale — or when MOTU_FONTS=all asks (text typed or fetched at run time).
  const { emoji, cjk } = scriptsUsed(join(APP, 'src/main/res'));
  const all = process.env.MOTU_FONTS === 'all';
  const EMOJI = 'NotoColorEmoji.ttf', CJK = 'NotoSansCJK-Regular.ttc';
  const extra = [...(all || cjk ? [CJK] : []), ...(all || emoji ? [EMOJI] : [])];
  if (extra.length) execFileSync('unzip', ['-oqj', dist, ...extra.map((f) => `fonts/${f}`), '-d', join(nat, 'fonts')]);
  console.log(`fonts: Roboto, symbols${extra.length ? ', ' + extra.join(', ') : ''}${all ? ' (MOTU_FONTS=all)' : extra.length ? ' (the app\'s strings use them)' : ' (no emoji or CJK in the app\'s strings; MOTU_FONTS=all adds them)'}`);
  // As Android's own fonts.xml declares them: one CJK collection, a face per language; emoji last.
  const extraFamilies = [
    ...(extra.includes(CJK) ? [['zh-Hans', 2], ['zh-Hant,zh-Bopo', 3], ['ja', 0], ['ko', 1]].map(([lang, i]) =>
      `  <family lang="${lang}">\n    <font weight="400" style="normal" index="${i}">${CJK}</font>\n  </family>\n`) : []),
    ...(extra.includes(EMOJI) ? [`  <family lang="und-Zsye">\n    <font weight="400" style="normal">${EMOJI}</font>\n  </family>\n`] : []),
  ].join('');
  const weights = [[100, 'Thin'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [700, 'Bold'], [900, 'Black']];
  const fonts = weights.flatMap(([w, n]) => [
    `    <font weight="${w}" style="normal">Roboto-${n}.ttf</font>`,
    `    <font weight="${w}" style="italic">Roboto-${n === 'Regular' ? '' : n}Italic.ttf</font>`]);
  writeFileSync(join(nat, 'fonts/fonts.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<familyset version="23">\n  <family name="sans-serif">\n${fonts.join('\n')}\n  </family>\n  <family>\n    <font weight="400" style="normal">${SYMBOLS}</font>\n  </family>\n${extraFamilies}</familyset>\n`);
  execFileSync('unzip', ['-oqj', join(m2, ver, allJar), 'icu/icudt*.dat', '-d', nat]);
  // Android's hyphenation patterns (54 files, 1.8 MB): Hyphenator.init maps every language's at boot,
  // so a WjASM snapshot holds them and a page never fetches them (wjasm/robo/run-node.sh mounts them).
  // Without them an app that turns hyphenation on gets none ("Target Hyphenator not found").
  execFileSync('unzip', ['-oqj', dist, 'hyphen-data/*', '-d', join(nat, 'hyphen-data')]);
  // The loader copies these into /files/ (java.io.File needs a real directory; /app/ is HTTP).
  writeFileSync(join(nat, 'fonts/files.txt'), ['fonts.xml', ...fonts.map((f) => f.replace(/.*>(.*)<.*/, '$1')), SYMBOLS, ...extra].join('\n') + '\n');
  native = cheerpj;
}

// CONTENT-ADDRESSED copies, so a browser keeps them (serve.mjs: /h/ is immutable) and a second boot asks
// the network for none of them: each classpath jar under its own hash — a rebuild re-downloads only the
// jars that changed — and each native runtime directory under the hash of all its files (its modules
// load their siblings by relative path). /h/<hash>/<path> is a link to <path>: still only static files.
const hashOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
const filesUnder = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile()).sort();
const link = (hash, rel) => {
  const at = join(OUT, 'h', hash, rel);
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(relative(dirname(at), join(OUT, rel)), at);
  return `/h/${hash}/${rel}`;
};
const versioned = classpath.map((p) => `/app${link(hashOf(join(OUT, p.replace(/^\/app\//, ''))), p.replace(/^\/app\//, ''))}`);
const dirs = {};
for (const d of ['native', 'native-gl']) {
  if (!existsSync(join(OUT, d))) continue;
  const h = createHash('sha256');
  for (const f of filesUnder(join(OUT, d))) h.update(f).update(hashOf(join(OUT, d, f)));
  dirs[`/${d}`] = link(h.digest('hex').slice(0, 16), d);
}
// A FIRST VISIT is a download: the page fetches its three big files itself, from the start and at once,
// as gzip (the host serves bytes as they are) — the boot archive (into the JVM's memory), the ICU data
// and the graphics runtime. `<file>.gz` beside each; the page falls back to the file when one is missing.
const GZ = [bootClasses, 'native/icudt75l.dat', 'native/motu_native.wasm', 'native-gl/motu_native.wasm'].filter((f) => f && existsSync(join(OUT, f)));
for (const f of GZ) writeFileSync(join(OUT, f + '.gz'), gzipSync(readFileSync(join(OUT, f)), { level: 9 }));
const boot = bootClasses ? `/app${link(hashOf(join(OUT, bootClasses)), bootClasses)}` : null;
if (boot) link(hashOf(join(OUT, bootClasses)), bootClasses + '.gz');
// The byte ranges a boot reads from each jar (build/boot-ranges.json, recorded by record-boot.mjs), for
// CheerpJ's preload: it fetches a file's listed ranges in one go when it first opens the file, instead
// of 128 KB at a time as classes are looked up. Keyed by the jar's name, kept only where the jar is
// still the one recorded (its content hash), so a rebuilt jar simply goes without.
const rangesFile = join(APP_MOTU, 'build/boot-ranges.json');
if (existsSync(rangesFile)) {
  const recorded = JSON.parse(readFileSync(rangesFile, 'utf8'));
  const current = new Map([...classpath.map((p) => join(OUT, p.replace(/^\/app\//, ''))), join(OUT, 'android-all', allJar)].map((f) => [basename(f), f]));
  const kept = {};
  for (const [name, { sha, ranges }] of Object.entries(recorded)) {
    const f = current.get(name);
    if (f && hashOf(f) === sha) kept[name] = ranges;
  }
  writeFileSync(join(OUT, 'boot-ranges.json'), JSON.stringify(kept));
  console.log(`boot ranges: ${Object.keys(kept).length} of ${Object.keys(recorded).length} recorded jars unchanged`);
}
writeFileSync(join(OUT, 'classpath.json'), JSON.stringify({ classpath: versioned, androidAll: `/app/android-all/${allJar}`, native, dirs, bootClasses: boot }, null, 2));
cpSync(join(HERE, 'index.html'), join(OUT, 'index.html'));
// The demo page's group (its own screen without ?app): the app's sample, the file a first launch reads.
const sample = join(APP, 'src/main/res/raw/sample_group.json');
if (existsSync(sample)) cpSync(sample, join(OUT, 'sample_group.json'));
// The browser JVM's module and what it reads beside it (jvm/README.md).
cpSync(join(HERE, 'jvm'), join(OUT, 'jvm'), { recursive: true, filter: (f) => !f.endsWith('.md') });
// Standalone probes (build/bench, not staged) stay reachable at /bench/ across restages.
if (existsSync(join(APP_MOTU, 'build/bench'))) symlinkSync('../bench', join(OUT, 'bench'));
console.log(`staged ${classpath.length} classpath jars + ${allJar} -> ${OUT}`);

/** Whether a class of the classpath names [what] (a constant-pool string), outside the entries [own] matches. */
function namedOutside(what, own) {
  const has = (buf) => buf.includes(what);
  for (const e of readFileSync(cpFile, 'utf8').split('\n').filter(Boolean)) {
    if (own.test(e) || !existsSync(e)) continue;
    if (statSync(e).isDirectory()) {
      for (const f of readdirSync(e, { recursive: true }).map(String)) if (f.endsWith('.class') && has(readFileSync(join(e, f)))) return true;
    } else if (e.endsWith('.jar')) {
      // unzip says 11 for a jar with no class, 1 for one with no entry at all (Firebase ships one): nothing named there.
      const r = spawnSync('unzip', ['-p', e, '*.class'], { maxBuffer: 1 << 30 });
      if (r.error || (r.status !== 0 && r.status !== 11 && !/zipfile is empty/.test(String(r.stderr)))) throw r.error ?? new Error(`unzip ${e}: ${r.stderr}`);
      if (has(r.stdout)) return true;
    }
  }
  return false;
}

/** Which fallback scripts the app's own string resources use (every values* directory). */
function scriptsUsed(res) {
  let text = '';
  if (existsSync(res)) for (const d of readdirSync(res)) {
    if (!d.startsWith('values')) continue;
    for (const f of readdirSync(join(res, d))) if (f.endsWith('.xml')) text += readFileSync(join(res, d, f), 'utf8');
  }
  return {
    emoji: /\p{Extended_Pictographic}/u.test(text.replace(/[©®™]/g, '')),
    cjk: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text),
  };
}
