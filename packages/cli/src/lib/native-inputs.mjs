// WHAT A NATIVE RENDER DEPENDS ON that no JavaScript import graph can see.
//
// A native island is drawn by a renderer process (lagoon.config.json `native.renderer`) from the app's
// own sources: an Android island is the app's Kotlin or Java, its XML layouts and resources, its Gradle
// build, and the renderer that runs them. The runtime fingerprint followed only the lagoon's imports, so
// a changed layout — or a changed renderer — replayed a verdict proved against the old one ("inputs
// unchanged"). Seen on the old Android example: a Toolbar added to the layout a region's root draws,
// and `check --region` replayed the previous pass.
//
// So the app's native sources are part of every key, found from the declared renderer script:
//  - the BUILD ROOT is the nearest folder above the script with a `settings.gradle(.kts)`;
//  - in it, the files that make the build: sources, XML, Gradle and properties files, and everything
//    under `res/` and `assets/` (a raw JSON, a drawable);
//  - and the scripts a build file applies from OUTSIDE that root (`apply from: '…/motu.gradle'`), with
//    the folder each one sits in: that is how an app takes a shared renderer from another tree.
// Build outputs, caches and machine-local files are left out: they change without the app changing.
//
// THE DIRECTION TO BE WRONG IN is "re-run", as for the rest of the fingerprint: a file here that does
// not reach a render only costs a re-proof.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, resolve, sep } from 'node:path';

const SKIP_DIRS = new Set(['build', '.gradle', '.git', 'node_modules', '.motu', '.idea', '.cxx', '.kotlin', '.externalNativeBuild']);
// C and C++: a renderer's native layer (an NDK it answers an app's libraries with) changes what renders.
const SOURCE_EXT = new Set(['.kt', '.kts', '.java', '.xml', '.gradle', '.properties', '.pro', '.toml', '.sh', '.aidl', '.c', '.h', '.cpp', '.patch']);
const MACHINE_LOCAL = new Set(['local.properties']);

/** The native renderer script a lagoon config declares, resolved from the lagoon folder; null when none. */
export function declaredRendererScript(lagoonDir) {
  const file = resolve(lagoonDir, 'lagoon.config.json');
  if (!existsSync(file)) return null;
  try {
    const script = JSON.parse(readFileSync(file, 'utf8'))?.native?.renderer;
    return typeof script === 'string' && script ? resolve(lagoonDir, script) : null;
  } catch {
    return null;
  }
}

/** The nearest folder at or above `dir` holding a Gradle settings file; null when there is none. */
export function gradleRoot(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(resolve(d, 'settings.gradle')) || existsSync(resolve(d, 'settings.gradle.kts'))) return d;
    if (dirname(d) === d) return null;
  }
}

/**
 * The Gradle root of the app the declared renderer runs: the one lagoon.config.json names (`native.gradle`,
 * a folder relative to it — for an app that is not above its motu project, as one fetched at a pin beside
 * it), else the nearest above the script.
 */
function rendererBuildRoot(lagoonDir, script) {
  try {
    const named = JSON.parse(readFileSync(resolve(lagoonDir, 'lagoon.config.json'), 'utf8'))?.native?.gradle;
    if (typeof named === 'string' && named) {
      const dir = resolve(lagoonDir, named);
      // Named and not there: an app not fetched yet. Never another build found above it instead.
      return gradleRoot(dir) === dir ? dir : null;
    }
  } catch {
    /* no config: found from the script */
  }
  return gradleRoot(dirname(script));
}

function sourcesUnder(root, out) {
  const walk = (dir, inResources) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(p, inResources || e.name === 'res' || e.name === 'assets');
      } else if (e.isFile() && !MACHINE_LOCAL.has(e.name) && (inResources || SOURCE_EXT.has(extname(e.name)))) {
        out.add(p);
      }
    }
  };
  walk(root, false);
}

/** `apply from: '…'` / `apply(from = "…")` in a Gradle file, resolved from that file's folder. */
function appliedScripts(file) {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/apply\s*\(?\s*from\s*[:=]\s*["']([^"']+)["']/g)]
    .map((m) => m[1])
    .filter((p) => !/^[a-z]+:\/\//i.test(p))
    .map((p) => resolve(dirname(file), p));
}

/**
 * Every file a native render of this project depends on, sorted; empty when the project declares no
 * renderer or its build root cannot be found (the script alone is then still listed, when it exists).
 */
export function nativeSourceFiles(lagoonDir) {
  const script = declaredRendererScript(lagoonDir);
  if (!script) return [];
  const files = new Set();
  if (existsSync(script)) files.add(script);
  const root = rendererBuildRoot(lagoonDir, script);
  if (!root) {
    swiftSources(script, files);
    return [...files].sort();
  }
  sourcesUnder(root, files);
  // An app beside its motu project: the project's own android/ (its providers, its roots) is not under it.
  if (!dirname(script).startsWith(root + sep)) sourcesUnder(dirname(script), files);
  // Shared build logic applied from outside the root, and the folder it lives in (its sources).
  const seen = new Set([root]);
  for (const f of [...files]) {
    if (!/\.gradle(\.kts)?$/.test(f)) continue;
    for (const applied of appliedScripts(f)) {
      if (!existsSync(applied)) continue;
      // Where it REALLY is: an app takes the renderer through its motu project's node_modules
      // (`../motu/node_modules/@motujs/android/motu.gradle`), a link INTO its own tree that the walk above
      // skips — judged by the path as written, the renderer would never be part of the key.
      const dir = dirname(realpathSync(applied));
      if (seen.has(dir) || dir === root || dir.startsWith(root + sep)) continue;
      seen.add(dir);
      try {
        if (statSync(dir).isDirectory()) sourcesUnder(dir, files);
      } catch {
        /* gone: nothing of it can reach a render */
      }
    }
  }
  return [...files].sort();
}

// ── iOS: a Swift package app, and what its lagoon host links ──────────────────────────────────────────
//
// The iOS renderer (examples/ios-hello/motu/ios/run-renderer.sh) builds a lagoon host from an XcodeGen
// spec beside the script: the app's Swift package (the nearest Package.swift above the script) and every
// local package the spec names (`packages: { X: { path: … } }`: motu's own renderer among them). A
// change in any of their sources, resources or manifests is a different render.

const SWIFT_SKIP = new Set(['.build', 'build', 'DerivedData', '.swiftpm', '.git', 'node_modules', '.motu']);
const SWIFT_EXT = new Set(['.swift', '.yml', '.yaml', '.json', '.plist', '.strings', '.xcstrings', '.sh', '.resolved', '.png', '.ttf', '.otf']);

/** The nearest folder at or above `dir` holding a Package.swift; null when there is none. */
export function swiftPackageRoot(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(resolve(d, 'Package.swift'))) return d;
    if (dirname(d) === d) return null;
  }
}

function swiftUnder(root, out) {
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) {
        if (!SWIFT_SKIP.has(e.name) && !e.name.endsWith('.xcodeproj')) walk(p);
      } else if (e.isFile() && SWIFT_EXT.has(extname(e.name))) {
        out.add(p);
      }
    }
  };
  walk(root);
}

function swiftSources(script, files) {
  const roots = new Set();
  const app = swiftPackageRoot(dirname(script));
  if (app) roots.add(app);
  for (const spec of ['project.yml', 'project.yaml']) {
    const file = resolve(dirname(script), spec);
    if (!existsSync(file)) continue;
    files.add(file);
    for (const m of readFileSync(file, 'utf8').matchAll(/^\s+path:\s*['"]?([^'"\s#]+)/gm)) {
      const dir = resolve(dirname(file), m[1]);
      if (existsSync(resolve(dir, 'Package.swift'))) roots.add(dir);
    }
  }
  for (const r of roots) swiftUnder(r, files);
}

/** The `applicationIdSuffix` of the `debug` build type (`debug { … }`, `getByName("debug") { … }`), or ''. */
function debugSuffix(text) {
  const types = /\bbuildTypes\s*\{/.exec(text);
  if (!types) return '';
  const inside = block(text, types.index + types[0].length);
  const debug = /(?:\bdebug|\b(?:getByName|named)\s*\(\s*["']debug["']\s*\))\s*\{/.exec(inside);
  if (!debug) return '';
  return /\bapplicationIdSuffix\s*(?:=\s*)?["']([\w.]+)["']/.exec(block(inside, debug.index + debug[0].length))?.[1] ?? '';
}

/** The text from [at], just past a `{`, to its `}`. */
function block(text, at) {
  let depth = 1, i = at;
  for (; i < text.length && depth; i++) depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
  return text.slice(at, i - 1);
}

/**
 * The application the declared renderer runs: the `applicationId` of the one application module in its
 * Gradle build (`namespace` when it sets none), with the debug build type's `applicationIdSuffix`: the
 * renderer is the debug app's unit test, so that is the package it answers with. Baked into the lagoon, so a page refuses a renderer that
 * runs another app — two apps' renderers answer on the same port and the same path. Null when there is
 * no renderer, no build, or not exactly one application module: there is then nothing to hold it to.
 */
export function nativeAppId(lagoonDir) {
  const ids = new Set();
  for (const module of androidAppModules(lagoonDir)) {
    const text = readFileSync(moduleBuild(module), 'utf8');
    const id = /\bapplicationId\s*(?:=\s*)?["']([\w.]+)["']/.exec(text) ?? /\bnamespace\s*(?:=\s*)?["']([\w.]+)["']/.exec(text);
    if (id) ids.add(id[1] + debugSuffix(text));
  }
  return ids.size === 1 ? [...ids][0] : null;
}

const moduleBuild = (dir) => ['build.gradle', 'build.gradle.kts'].map((n) => resolve(dir, n)).find((f) => existsSync(f));

/** The application modules of the Gradle build the declared renderer runs: their folders. */
export function androidAppModules(lagoonDir) {
  const script = declaredRendererScript(lagoonDir);
  const root = script && rendererBuildRoot(lagoonDir, script);
  if (!root) return [];
  let modules;
  try {
    modules = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name)).map((e) => resolve(root, e.name));
  } catch {
    return [];
  }
  return modules.filter((m) => {
    const file = moduleBuild(m);
    return file && /com\.android\.application|android\.application|androidApplication/.test(readFileSync(file, 'utf8'));
  });
}

/**
 * The name a renderer hub knows a project's app by: its Android `applicationId`, else (an iOS app) the
 * project's published slug, else its folder. The page asks the hub for it, and `motu renderer` registers it.
 */
export function hubAppId(lagoonDir, project) {
  const app = nativeAppId(lagoonDir);
  if (app) return app;
  let dir = resolve(lagoonDir);
  while (dir !== dirname(dir) && !existsSync(resolve(dir, 'motu.config.json'))) dir = dirname(dir);
  let slug;
  try { slug = JSON.parse(readFileSync(resolve(dir, 'motu.config.json'), 'utf8')).publishAs?.slug; } catch { /* defaults */ }
  return slug || basename(project ?? (dir === dirname(dir) ? resolve(lagoonDir) : dir));
}
