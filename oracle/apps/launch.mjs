#!/usr/bin/env node
// Launches real apps on Linux: the apps survey.mjs finds to compile, built and linked for real, started
// as iOS starts them, their first screen drawn, then the taps asked for.
//
//   node launch.mjs build <apps dir> <work dir> owner/name …      one host package, every app in it
//   node launch.mjs shoot <work dir> <owner/name> <out dir> [tap text …]
//       <out dir>/0.png, 1.png … and what each says (its readable nodes), one after each tap
//
// Nothing of an app is stored in the repository. An app's own sources are changed only as its Linux host
// changes them (objc-free.mjs; `os(iOS)` read as true). There is no network: what an app downloads is
// missing, as on a phone in flight mode. Exits 0, 1 when the app contradicted (no window, nothing to
// tap), 2 when it could not run. Held-out apps are refused.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripped } from '../../swift/linux-renderer/objc-free.mjs';
import { appTargets, walk } from './xcode.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const held = JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8')).apps;
const module = (app) => app.split('/')[1].replace(/\W/g, '_');
const refuse = (apps) => { for (const a of apps) if (held.includes(a)) { console.error(`${a} is held out`); process.exit(2); } };
const [command, ...rest] = process.argv.slice(2);
if (command === 'build' && rest.length >= 3) build(...[resolve(rest[0]), resolve(rest[1])], rest.slice(2));
else if (command === 'shoot' && rest.length >= 3) await shoot(resolve(rest[0]), rest[1], resolve(rest[2]), rest.slice(3));
else { console.error('usage: launch.mjs build <apps dir> <work dir> owner/name … | shoot <work dir> owner/name <out dir> [tap …]'); process.exit(2); }

function build(appsDir, work, apps) {
  refuse(apps);
  const renderer = join(repo, 'swift/linux-renderer');
  const products = new Set([...readFileSync(join(renderer, 'Package.swift'), 'utf8').matchAll(/name: "(\w+)"/g)].map((m) => m[1]));
  const alias = { Combine: 'Combine', os: 'MotuOS', OSLog: 'MotuOSLog', QuartzCore: 'MotuQuartzCore', ImageIO: 'MotuImageIO' };
  rmSync(join(work, 'Sources'), { recursive: true, force: true });
  const targets = [], entries = [];
  for (const app of apps) {
    const root = join(appsDir, app.replace('/', '__')); const projects = [];
    walk(root, (p, dir) => { if (!dir) return; if (/\/(Pods|Carthage)$/.test(p)) return false; if (p.endsWith('.xcodeproj')) { projects.push(p); return false; } });
    const t = projects.flatMap(appTargets).sort((a, b) => b.swiftFiles.length - a.swiftFiles.length)[0];
    if (!t) { console.error(`${app}: no iOS application target`); process.exit(2); }
    if (t.models.length) { console.error(`${app}: its Core Data model is not built here yet`); process.exit(2); }
    const name = module(app), dir = join(work, 'Sources', name); mkdirSync(dir, { recursive: true });
    const uses = new Set(['SwiftUI', 'UIKit', 'CoreData', 'Observation', 'AppleAdditions', 'Combine']); let main = null, scene = null;
    t.swiftFiles.forEach((f, i) => {
      let text = readFileSync(f, 'utf8'); text = stripped(text) ?? text;
      text = text.replace(/^(\s*(?:@\w+\s+)*import\s+\w+)\.\w+[ \t]*$/gm, '$1');
      text = text.replace(/^(\s*#(?:else)?if\b.*)$/gm, (l) => l.replace(/\bos\(iOS\)/g, 'canImport(UIKit)').replace(/\btargetEnvironment\(simulator\)/g, 'canImport(UIKit)'));
      for (const m of text.matchAll(/^\s*(?:@\w+\s+)*import\s+(\w+)/gm)) { const p = alias[m[1]] ?? m[1]; if (products.has(p)) uses.add(p); }
      // The host's main is the process's: the app's own entry becomes a name.
      text = text.replace(/^\s*@(?:UIApplicationMain|NSApplicationMain)\b/gm, '');
      main ??= /@main\s+(?:struct|class|enum)\s+(\w+)[^{]*\bApp\b/.exec(text)?.[1] ?? null;
      text = text.replace(/@main\b(\s+class)/g, '$1');
      scene ??= /class\s+(\w+)\s*:[^{]*\bUIWindowSceneDelegate\b/.exec(text)?.[1] ?? null;
      writeFileSync(join(dir, `${i}~${basename(f)}`), text);
    });
    if (!main && !scene) { console.error(`${app}: neither an App nor a scene delegate`); process.exit(2); }
    // Made in the app's own module, where its types need no module's name (Weather has a type Weather).
    writeFileSync(join(dir, 'MotuEntry.swift'), `import MotuRenderer\n\n@MainActor public let ${name}_motuEntry = ${main ? `MotuIsland(app: { ${main}() })` : `MotuIsland(sceneDelegate: { ${scene}() })`}\n`);
    entries.push(`    "${name}": ${name}_motuEntry,`);
    targets.push(`app("${name}", uses: [${[...uses].map((u) => `"${u}"`).join(', ')}])`);
    // Its bundle: on iOS every resource is at the top of the app's folder.
    const bundle = join(work, 'bundles', name); rmSync(bundle, { recursive: true, force: true }); mkdirSync(bundle, { recursive: true });
    for (const r of t.resources) if (statSync(r).isDirectory() ? r.endsWith('.xcassets') : true) cpSync(r, join(bundle, /\/(\w[\w-]*\.lproj)\//.test(r) ? join(/\/(\w[\w-]*\.lproj)\//.exec(r)[1], basename(r)) : basename(r)), { recursive: true });
  }
  const host = join(work, 'Sources/AppsHost'); mkdirSync(host, { recursive: true });
  writeFileSync(join(host, 'main.swift'), `import MotuRenderer\nimport SwiftUI\n${apps.map((a) => `import ${module(a)}`).join('\n')}\n\nMotuLagoon(registry: [\n${entries.join('\n')}\n]).run()\n`);
  writeFileSync(join(work, 'Package.swift'), `// swift-tools-version:6.0
// Generated by oracle/apps/launch.mjs.
import Foundation
import PackageDescription

let engine: Package.Dependency = ProcessInfo.processInfo.environment["MOTU_OPENSWIFTUI"].flatMap { $0.isEmpty ? nil : Package.Dependency.package(path: $0) }
    ?? .package(url: "https://github.com/Scorbutics/OpenSwiftUI.git", branch: "linux/text")
let aliases = ["-module-alias", "Combine=MotuCombine", "-module-alias", "os=MotuOS", "-module-alias", "OSLog=MotuOSLog", "-module-alias", "QuartzCore=MotuQuartzCore", "-module-alias", "ImageIO=MotuImageIO"]
// What Foundation and SwiftUI bring on iOS (survey.mjs).
let implicit = ["Foundation", "FoundationNetworking", "CoreData", "Observation", "AppleAdditions", "MotuCombine"].flatMap { ["-Xfrontend", "-import-module", "-Xfrontend", $0] }
func app(_ name: String, uses: [String]) -> Target {
    .target(name: name, dependencies: (uses + ["MotuRenderer"]).map { .product(name: $0, package: "linux-renderer") }, swiftSettings: [
        .swiftLanguageMode(.v5), .unsafeFlags(aliases + implicit + ["-parse-as-library", "-suppress-warnings", "-Xfrontend", "-entry-point-function-name", "-Xfrontend", name + "_main"]),
    ])
}
let package = Package(
    name: "AppsOnLinux",
    dependencies: [.package(path: "${renderer}"), engine],
    targets: [
        ${targets.join(',\n        ')},
        .executableTarget(name: "AppsHost", dependencies: [${apps.map((a) => `"${module(a)}"`).join(', ')}, .product(name: "SwiftUI", package: "linux-renderer"), .product(name: "MotuRenderer", package: "linux-renderer")], swiftSettings: [.unsafeFlags(aliases)]),
    ],
    swiftLanguageModes: [.v5]
)
`);
  const r = spawnSync('swift', ['build', '--package-path', work, '--manifest-cache', 'local', '--product', 'AppsHost', '-Xswiftc', '-disable-incremental-imports'], { encoding: 'utf8', maxBuffer: 1 << 30, env: process.env });
  writeFileSync(join(work, 'build.log'), r.stdout + r.stderr);
  const errors = [...new Set((r.stdout + r.stderr).split('\n').filter((l) => /^\S+:\d+:\d+: error:|^error:|undefined reference/.test(l)))];
  if (r.status !== 0) { console.error(errors.slice(0, 30).join('\n') || r.stderr.slice(-2000)); process.exit(1); }
  console.log(`built: ${apps.map(module).join(', ')}`);
}

async function shoot(work, app, out, taps) {
  refuse([app]);
  const name = module(app), bundle = join(work, 'bundles', name), exe = join(bundle, 'AppsHost');
  // Beside its resources, as in an iOS bundle: Bundle.main is the executable's folder. A link of its
  // own, so that the process's path is there.
  rmSync(exe, { force: true });
  const built = join(work, '.build/debug/AppsHost'); try { linkSync(built, exe); } catch { copyFileSync(built, exe); }
  mkdirSync(out, { recursive: true });
  const catalogs = readdirSync(bundle).filter((f) => f.endsWith('.xcassets')).map((f) => join(bundle, f)).join(':');
  // The app's own fonts, by the names inside them (iOS: UIAppFonts).
  const fonts = readdirSync(bundle).filter((f) => /\.(ttf|otf)$/i.test(f)).map((f) => join(bundle, f)).join(':');
  const port = 19100 + (process.pid % 800);
  const child = spawn(exe, [], { cwd: bundle, env: { ...process.env, MOTU_RENDERER_PORT: String(port), OPENSWIFTUI_ASSET_CATALOGS: catalogs, OPENSWIFTUI_FONTS: fonts, OPENSWIFTUI_SYMBOLS: process.env.OPENSWIFTUI_SYMBOLS ?? join(repo, 'examples/ios-samples/symbols/symbols.json') } });
  let log = ''; let gone = null; child.stdout.on('data', (d) => log += d); child.stderr.on('data', (d) => log += d);
  child.on('exit', (code, signal) => { gone = signal ?? code; });
  const end = (rc) => { writeFileSync(join(out, 'log.txt'), log); child.kill(); process.exit(rc); };
  const until = async (test, ms) => { const t = Date.now(); while (!test()) { if (gone !== null || Date.now() - t > ms) return false; await new Promise((r) => setTimeout(r, 50)); } return true; };
  if (!await until(() => log.includes('MOTU_RENDERER_READY'), 60000)) { console.error(`${app}: the host did not start\n${log.slice(-600)}`); end(2); }
  const ws = new WebSocket(`ws://127.0.0.1:${port}`); const answers = new Map(); let seq = 0;
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.seq !== undefined) answers.set(j.seq, j); };
  await new Promise((ok) => { ws.onopen = ok; ws.onerror = ok; });
  const ask = async (msg) => { const s = ++seq; ws.send(JSON.stringify({ ...msg, seq: s }));
    if (!await until(() => answers.has(s), 90000)) { console.error(`${app}: ${gone !== null ? `CRASHED (${gone})` : 'no answer in 90 s'} at ${msg.action} ${msg.text ?? ''}\n${log.slice(-1500)}`); end(1); }
    return answers.get(s); };
  let shot = 0;
  for (const msg of [{ action: 'launch', activity: name }, ...taps.map((text) => ({ action: 'tap', text }))]) {
    const a = await ask({ type: 'app', picture: true, ...msg });
    if (!a.png) { console.error(`${app}: ${msg.action} ${msg.text ?? ''}: ${a.message ?? a.error ?? JSON.stringify(a).slice(0, 400)}`); end(1); }
    writeFileSync(join(out, `${shot}.png`), Buffer.from(a.png, 'base64'));
    console.log(`${shot++} ${msg.action} ${msg.text ?? ''} (${a.ms} ms: engine ${Math.round(a.timing.engine)}, draw ${Math.round(a.timing.draw)}, encode ${Math.round(a.timing.encode)}): ${a.semantics.nodes.map((n) => `${n.clickable ? '[' + n.text + ']' : n.text}`).join(' | ').replace(/\n/g, ' ')}`);
  }
  end(0);
}
