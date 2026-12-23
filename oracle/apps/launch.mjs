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
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCatalogs, infoPlist } from './bundle.mjs';
import { aliases, appUnits, implicitImports } from './units.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const held = JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8')).apps;
const module = (app) => app.split('/')[1].replace(/\W/g, '_');
const refuse = (apps) => { for (const a of apps) if (held.includes(a)) { console.error(`${a} is held out`); process.exit(2); } };
const [command, ...rest] = process.argv.slice(2);
if (command === 'build' && rest.length >= 3) await build(...[resolve(rest[0]), resolve(rest[1])], rest.slice(2));
else if (command === 'shoot' && rest.length >= 3) await shoot(resolve(rest[0]), rest[1], resolve(rest[2]), rest.slice(3));
else { console.error('usage: launch.mjs build <apps dir> <work dir> owner/name … | shoot <work dir> owner/name <out dir> [tap …]'); process.exit(2); }

async function build(appsDir, work, apps) {
  refuse(apps);
  const renderer = join(repo, 'swift/linux-renderer'), host = join(repo, 'examples/ios-samples/motu/linux/.build/host/debug');
  const products = new Set([...readFileSync(join(renderer, 'Package.swift'), 'utf8').matchAll(/(?:name: |^for \(name.*|\(|\), \()"(\w+)"/gm)].flatMap((m) => [...m[0].matchAll(/"(\w+)"/g)].map((x) => x[1])));
  for (const m of ['MotuQuartzCore', 'MotuImageIO']) products.add(m); // named by Package.swift's module()
  const by = { ...aliases, Combine: 'Combine' };
  // The modules an app finds without bringing them: motu's, the toolchain's.
  const swiftc = realpathSync(spawnSync('sh', ['-c', 'command -v swiftc'], { encoding: 'utf8' }).stdout.trim());
  const have = new Set([...Object.keys(aliases), 'Swift', 'Glibc', 'CoreFoundation', ...[join(dirname(swiftc), '../lib/swift/linux'), join(host, 'Modules')].flatMap((d) => readdirSync(d)).filter((f) => f.endsWith('.swiftmodule')).map((f) => f.slice(0, -12))]);
  rmSync(join(work, 'Sources'), { recursive: true, force: true });
  const targets = [], entries = [], models = [], hostUses = [];
  for (const app of apps) {
    const name = module(app), scratch = join(work, 'units', name); rmSync(scratch, { recursive: true, force: true }); mkdirSync(scratch, { recursive: true });
    const { target: t, units, missing, error } = await appUnits(app, { appsDir, work: scratch, have, codegen: join(host, 'motu-coredata-codegen-tool') });
    if (error) { console.error(`${app}: ${error}`); process.exit(2); }
    // Each module under a name of its own (`<App>_<Module>`): two apps bring two versions of one package, and
    // an app's Charts is not motu's. Its sources find it by alias.
    const linked = new Map(units.filter((u) => !u.app).map((u) => [u.name, `${name}_${u.name}`]));
    const bundle = join(work, 'bundles', name); rmSync(bundle, { recursive: true, force: true }); mkdirSync(bundle, { recursive: true });
    const catalogs = [];
    for (const u of units) {
      const as = u.app ? name : linked.get(u.name), dir = join(work, 'Sources', as); mkdirSync(dir, { recursive: true });
      const uses = new Set(['SwiftUI', 'UIKit', 'CoreData', 'Observation', 'AppleAdditions', 'Combine', 'MotuCoreGraphics']); let main = null, scene = null;
      for (const f of u.files) {
        let text = readFileSync(f, 'utf8');
        if (u.app) {
          // The host's main is the process's: the app's own entry becomes a name.
          text = text.replace(/^\s*@(?:UIApplicationMain|NSApplicationMain)\b/gm, '');
          main ??= /@main\s+(?:struct|class|enum)\s+(\w+)[^{]*\bApp\b/.exec(text)?.[1] ?? null;
          text = text.replace(/@main\b(\s+class)/g, '$1');
          scene ??= /class\s+(\w+)\s*:[^{]*\bUIWindowSceneDelegate\b/.exec(text)?.[1] ?? null;
        }
        writeFileSync(join(dir, basename(f)), text);
      }
      const own = [];
      for (const m of u.imports.keys()) { if (linked.has(m)) own.push(linked.get(m)); else if (products.has(by[m] ?? m)) uses.add(by[m] ?? m); else if (missing[m]) { console.error(`${app}: ${m} is not there (${missing[m].why ?? 'nothing gives it'})`); process.exit(2); } }
      if (u.app) {
        if (!main && !scene) { console.error(`${app}: neither an App nor a scene delegate`); process.exit(2); }
        // Made in the app's own module, where its types need no module's name (Weather has a type Weather).
        writeFileSync(join(dir, 'MotuEntry.swift'), `import MotuRenderer\n\n@MainActor public let ${name}_motuEntry = ${main ? `MotuIsland(app: { ${main}() })` : `MotuIsland(sceneDelegate: { ${scene}() })`}\n`);
        entries.push(`    "${name}": ${name}_motuEntry,`);
      }
      const quoted = (l) => `[${[...l].map((x) => `"${x}"`).join(', ')}]`;
      targets.push(`app("${as}", of: ${quoted(own)}, uses: ${quoted(uses)}, defines: ${quoted(u.defines)}, modules: ${quoted([...linked].map(([m, n]) => `${m}=${n}`))}, regex: ${!!(u.app && t.bareSlashRegex)}, crypto: ${u.imports.has('CryptoKit') || u.imports.has('Crypto')})`);
      // Its bundle: on iOS every resource is at the top of the app's folder.
      for (const r of u.resources) { if (r.endsWith('.xcstrings')) { catalogs[u.app ? 'unshift' : 'push']({ file: r, table: basename(r, '.xcstrings') }); continue; } const lproj = /\/([\w-]+\.lproj)\//.exec(r)?.[1]; if (existsSync(r) && (!statSync(r).isDirectory() || r.endsWith('.xcassets'))) { const to = join(bundle, lproj ?? '', basename(r)); cpSync(r, existsSync(to) ? join(bundle, lproj ?? '', `${u.name}~${basename(r)}`) : to, { recursive: true }); } }
    }
    compileCatalogs(catalogs, bundle);
    writeFileSync(join(bundle, 'Info.plist'), infoPlist(t.info, t.name));
    // The accessors Core Data gives the app's @NSManaged properties at run time (managed-accessors.mjs).
    for (const m of t.models) cpSync(m, join(bundle, basename(m)), { recursive: true });
    if (t.models.length) { models.push(name); const dir = join(work, 'Sources', `${name}_Accessors`); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'Accessors.swift'), ''); targets.push(`.target(name: "${name}_Accessors", dependencies: [.product(name: "CoreData", package: "linux-renderer")])`); hostUses.push(`${name}_Accessors`); }
  }
  const host_ = join(work, 'Sources/AppsHost'); mkdirSync(host_, { recursive: true });
  writeFileSync(join(host_, 'main.swift'), `import MotuRenderer\nimport SwiftUI\n${apps.map((a) => `import ${module(a)}`).join('\n')}\n\nMotuLagoon(registry: [\n${entries.join('\n')}\n]).run()\n`);
  writeFileSync(join(work, 'Package.swift'), `// swift-tools-version:6.0
// Generated by oracle/apps/launch.mjs.
import Foundation
import PackageDescription

let engine: Package.Dependency = ProcessInfo.processInfo.environment["MOTU_OPENSWIFTUI"].flatMap { $0.isEmpty ? nil : Package.Dependency.package(path: $0) }
    ?? .package(url: "https://github.com/Scorbutics/OpenSwiftUI.git", branch: "linux/text")
let aliases = [${Object.entries(aliases).map(([k, v]) => `"${k}=${v}"`).join(', ')}].flatMap { ["-module-alias", $0] }
// What Foundation and SwiftUI bring on iOS (units.mjs).
let implicit = [${implicitImports.map((m) => `"${m}"`).join(', ')}].flatMap { ["-Xfrontend", "-import-module", "-Xfrontend", $0] }
func app(_ name: String, of own: [String], uses: [String], defines: [String], modules: [String], regex: Bool, crypto: Bool) -> Target {
    .target(name: name, dependencies: own.map { .target(name: $0) } + (uses + ["MotuRenderer"]).map { .product(name: $0, package: "linux-renderer") } + (crypto ? [.product(name: "Crypto", package: "swift-crypto")] : []), swiftSettings: [
        .swiftLanguageMode(.v5), .unsafeFlags(aliases + modules.flatMap { ["-module-alias", $0] } + implicit + defines.map { "-D\\($0)" } + (regex ? ["-enable-bare-slash-regex"] : []) + ["-parse-as-library", "-suppress-warnings", "-Xfrontend", "-entry-point-function-name", "-Xfrontend", name + "_main"]),
    ])
}
let package = Package(
    name: "AppsOnLinux",
    dependencies: [.package(path: "${renderer}"), engine, .package(url: "https://github.com/apple/swift-crypto.git", from: "3.8.0")],
    targets: [
        ${targets.join(',\n        ')},
        .executableTarget(name: "AppsHost", dependencies: [${[...apps.map(module), ...hostUses].map((a) => `"${a}"`).join(', ')}, .product(name: "SwiftUI", package: "linux-renderer"), .product(name: "MotuRenderer", package: "linux-renderer")], swiftSettings: [.unsafeFlags(aliases)]),
    ],
    swiftLanguageModes: [.v5]
)
`);
  let log = '';
  const swift = (...a) => { const r = spawnSync('swift', ['build', '--package-path', work, '--manifest-cache', 'local', ...a, '-Xswiftc', '-disable-incremental-imports'], { encoding: 'utf8', maxBuffer: 1 << 30, env: process.env }); log += r.stdout + r.stderr; writeFileSync(join(work, 'build.log'), log);
    if (r.status === 0) return;
    const errors = [...new Set((r.stdout + r.stderr).split('\n').filter((l) => /^\S+:\d+:\d+: error:|^error:|undefined reference/.test(l)))];
    console.error(errors.slice(0, 30).join('\n') || r.stderr.slice(-2000)); process.exit(1); };
  for (const name of models) {
    swift('--target', name);
    const r = spawnSync('node', [join(renderer, 'managed-accessors.mjs'), join(work, 'Sources', `${name}_Accessors`, 'Accessors.swift'), join(work, '.build/debug', `${name}.build`)], { encoding: 'utf8' });
    if (r.status !== 0) { console.error(`${name}: ${r.stderr}`); process.exit(2); }
  }
  swift('--product', 'AppsHost');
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
    const a = await ask({ type: 'app', picture: true, play: Number(process.env.MOTU_APP_PLAY ?? 2), ...msg });
    if (!a.png) { console.error(`${app}: ${msg.action} ${msg.text ?? ''}: ${a.message ?? a.error ?? JSON.stringify(a).slice(0, 400)}`); end(1); }
    writeFileSync(join(out, `${shot}.png`), Buffer.from(a.png, 'base64'));
    console.log(`${shot++} ${msg.action} ${msg.text ?? ''} (${a.ms} ms: engine ${Math.round(a.timing.engine)}, draw ${Math.round(a.timing.draw)}, encode ${Math.round(a.timing.encode)}): ${a.semantics.nodes.map((n) => `${n.clickable ? '[' + n.text + ']' : n.text}`).join(' | ').replace(/\n/g, ' ')}`);
  }
  end(0);
}
