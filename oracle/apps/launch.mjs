#!/usr/bin/env node
// Launches real apps on Linux: the apps survey.mjs finds to compile, built and linked for real, started
// as iOS starts them, their first screen drawn, then the taps asked for.
//
//   node launch.mjs build <apps dir> <work dir> owner/name …      one host package, every app in it
//   node launch.mjs page <apps dir> <work dir> owner/name …       the same apps' sources and bundles for the
//       browser's build (examples/ios-samples/motu/linux with MOTU_WASM=1, whose PageApps/ is this <work dir>):
//       page-apps.json, its targets. `owner/name:-Key Value …` gives an app launch arguments, as its Xcode scheme or its
//       UI tests do (its own sample data, say). MOTU_COREDATA_CODEGEN: motu-coredata-codegen, built for this machine
//   node launch.mjs shoot <work dir> <owner/name> <out dir> [tap text …]
//       <out dir>/0.png, 1.png … and what each says (its readable nodes, 0.json …), one after each tap
//       (`(drag 200,600 200,400)`: a finger from a point to another, lifted there)
//       (`(press) Lunch`: a finger held on what says Lunch; `(swipe left) Lunch`, `(swipe right) Lunch`, `(swipe left far) Lunch`)
//       (`Title:=Lunch` types Lunch into the field that says Title; `=Lunch` and `=\n` on the keyboard, a field tapped first)
//   node launch.mjs walk <work dir> <owner/name> <out dir> [seconds]
//       every control it can reach tapped, every form filled in: a picture of each screen, what crashed, what did nothing (walk.json)
//
// MOTU_APP_OPTIMIZE=1 builds optimized: how fast an app answers is only to be judged so (a debug build is several times slower).
// MOTU_APP_DEVICE='{"permissions":{"speech":"granted"}}' is the device it launches on (motu's knobs).
// Nothing of an app is stored in the repository. An app's own sources are changed only as its Linux host
// changes them (objc-free.mjs; `os(iOS)` read as true). What an app downloads arrives when this machine
// reaches it. Exits 0, 1 when the app contradicted (no window, nothing to
// tap), 2 when it could not run. Held-out apps are refused.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCatalogs, infoPlist } from '../../swift/linux-renderer/apps/bundle.mjs';
import { aliases, appUnits, implicitImports, solverLimits } from '../../swift/linux-renderer/apps/units.mjs';

/** `(press) text`, `(swipe left) text`, `(swipe right) text`, `(swipe left far) text`: AppShots' words, on what says it. */
const FINGER = /^\((press|swipe left|swipe right|swipe left far)\) (.+)$/;

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const held = JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8')).apps;
const module = (app) => app.split('/')[1].replace(/\W/g, '_').replace(/^\d/, '_$&');
const refuse = (apps) => { for (const a of apps) if (held.includes(a)) { console.error(`${a} is held out`); process.exit(2); } };
const [command, ...rest] = process.argv.slice(2);
if (command === 'build' && rest.length >= 3) await build(...[resolve(rest[0]), resolve(rest[1])], rest.slice(2));
else if (command === 'page' && rest.length >= 3) await build(...[resolve(rest[0]), resolve(rest[1])], rest.slice(2), true);
else if (command === 'shoot' && rest.length >= 3) await shoot(resolve(rest[0]), rest[1], resolve(rest[2]), rest.slice(3));
else if (command === 'walk' && rest.length >= 3) await walk(resolve(rest[0]), rest[1], resolve(rest[2]), Number(rest[3] ?? 60));
else { console.error('usage: launch.mjs build|page <apps dir> <work dir> owner/name … | shoot <work dir> owner/name <out dir> [tap …] | walk <work dir> owner/name <out dir> [seconds]'); process.exit(2); }

async function build(appsDir, work, apps, page = false) {
  // `owner/name:-Key Value …`: UserDefaults' argument domain, read by the app before anything is set.
  const launched = new Map(apps.map((a) => a.split(/:(.*)/s)).map(([a, args]) => [a, [...(args ?? '').matchAll(/-(\S+)\s+(\S+)/g)].map(([, k, v]) => [k, v])]));
  apps = [...launched.keys()];
  refuse(apps);
  const renderer = join(repo, 'swift/linux-renderer'), host = join(repo, 'examples/ios-samples/motu/linux/.build/host/debug');
  const products = new Set([...readFileSync(join(renderer, 'Package.swift'), 'utf8').matchAll(/(?:name: |^for \(name.*|\(|\), \()"(\w+)"/gm)].flatMap((m) => [...m[0].matchAll(/"(\w+)"/g)].map((x) => x[1])));
  for (const m of ['MotuQuartzCore', 'MotuImageIO']) products.add(m); // named by Package.swift's module()
  const by = { ...aliases, Combine: 'Combine' };
  // The modules an app finds without bringing them: motu's, the toolchain's.
  const swiftc = realpathSync(spawnSync('sh', ['-c', 'command -v swiftc'], { encoding: 'utf8' }).stdout.trim());
  const have = new Set([...Object.keys(aliases), 'Swift', 'Glibc', 'CoreFoundation', ...(page ? [] : [join(host, 'Modules')]).concat(join(dirname(swiftc), '../lib/swift/linux')).filter((d) => existsSync(d)).flatMap((d) => readdirSync(d)).filter((f) => f.endsWith('.swiftmodule')).map((f) => f.slice(0, -12))]);
  // The browser's Foundation has no networking module of its own (AppleAdditions has it), and no Dispatch.
  // (What motu gives, built already or not: a `#if canImport(EventKit)` holds the first time too.)
  for (const m of products) have.add(m);
  if (page) { for (const m of ['FoundationNetworking', 'Glibc']) have.delete(m); }
  rmSync(join(work, 'Sources'), { recursive: true, force: true });
  const targets = [], cTargets = new Set(), described = [], entries = [], models = [], hostUses = [], modules = [];
  for (const app of apps) {
    const name = module(app), scratch = join(work, 'units', name); rmSync(scratch, { recursive: true, force: true }); mkdirSync(scratch, { recursive: true });
    const { target: t, units, missing, plugins, error } = await appUnits(app, { appsDir, work: scratch, have, codegen: page ? resolve(process.env.MOTU_COREDATA_CODEGEN) : join(host, 'motu-coredata-codegen-tool'), swiftc });
    if (error) { console.error(`${app}: ${error}`); process.exit(2); }
    // Each module under a name of its own (`<App>_<Module>`): two apps bring two versions of one package, and
    // an app's Charts is not motu's. Its sources find it by alias.
    const linked = new Map(units.filter((u) => !u.app && !u.c).map((u) => [u.name, `${name}_${u.name}`]));
    // (An app that shows a library of its own name: the app's module takes another.)
    const self = linked.has(name) ? `${name}_App` : name; modules.push(self);
    const bundle = join(work, 'bundles', name); rmSync(bundle, { recursive: true, force: true }); mkdirSync(bundle, { recursive: true });
    const catalogs = [], packaged = new Set();
    // The modules with a model's classes: the app's, or one of its own beside it (MabyKit).
    const managed = new Set(t.models.length ? [self] : []);
    // (C has no module alias: a C module keeps its name, one for every app.)
    const linkC = (u) => { if (cTargets.has(u.name)) return; cTargets.add(u.name); const to = join(work, 'Sources', `C_${u.name}`); cpSync(u.c.base, to, { recursive: true, filter: (f) => !/\/\.git(\/|$)/.test(f) });
      if (u.c.system) { targets.push(`.systemLibrary(name: "${u.name}", path: "Sources/C_${u.name}")`); return; }
      const list = (l) => `[${l.map((x) => JSON.stringify(x)).join(', ')}]`;
      targets.push(`.target(name: "${u.name}", dependencies: ${list(u.c.needs.filter((n) => units.some((x) => x.name === n && x.c)))}, path: "Sources/C_${u.name}", exclude: ${list(u.c.exclude.filter((e) => existsSync(join(to, e))))}, publicHeadersPath: ${JSON.stringify(relative(u.c.base, u.c.include))}, cSettings: [${[...u.c.search.map((s) => `.headerSearchPath(${JSON.stringify(s)})`), ...(u.c.defines ?? []).map(([n, to]) => `.define(${JSON.stringify(n)}${to === null ? '' : `, to: ${JSON.stringify(to)}`})`)].join(', ')}], linkerSettings: [${(u.c.links ?? []).map((l) => `.linkedLibrary(${JSON.stringify(l)})`).join(', ')}])`); };
    for (const u of units) {
      if (u.c) { linkC(u); continue; }
      const as = u.app ? self : linked.get(u.name), dir = join(work, 'Sources', as); mkdirSync(dir, { recursive: true });
      const uses = new Set(['SwiftUI', 'UIKit', 'CoreData', 'Observation', 'AppleAdditions', 'Combine', 'MotuCoreGraphics']); let main = null, scene = null, delegate = null;
      for (const f of u.files) {
        let text = readFileSync(f, 'utf8');
        if (u.app) {
          // An app older than scenes: its delegate makes the window itself.
          delegate ??= /@(?:UIApplicationMain|main)\b[^{]*?\bclass\s+(\w+)\s*:[^{]*\bUIApplicationDelegate\b/.exec(text)?.[1] ?? null;
          // The host's main is the process's: the app's own entry becomes a name.
          text = text.replace(/^\s*@(?:UIApplicationMain|NSApplicationMain)\b/gm, '');
          main ??= /@main\s+(?:@\w+\s+|(?:public|final)\s+)*(?:struct|class|enum)\s+(\w+)[^{]*\bApp\b/.exec(text)?.[1] ?? null;
          text = text.replace(/@main\b(\s+class)/g, '$1');
          // An app is no package, though it is built as one here.
          text = text.replace(/^(\s*#(?:if|elseif)\b.*)\bSWIFT_PACKAGE\b/gm, '$1NO_PACKAGE');
          scene ??= /class\s+(\w+)\s*:[^{]*\bUIWindowSceneDelegate\b/.exec(text)?.[1] ?? null;
        }
        if (/@NSManaged\b/.test(text)) managed.add(as);
        writeFileSync(join(dir, basename(f)), text);
      }
      const own = [];
      for (const m of u.imports.keys()) { if (linked.has(m)) own.push(linked.get(m)); else if (units.some((x) => x.c && x.name === m)) own.push(m); else if ((by[m] ?? m) === 'Crypto') continue; /* `crypto` below: a package's, not the renderer's */ else if (products.has(by[m] ?? m)) uses.add(by[m] ?? m); else if (missing[m]) { console.error(`${app}: ${m} is not there (${missing[m].why ?? 'nothing gives it'})`); process.exit(2); } }
      if (u.app) {
        if (!main && !scene && !delegate) { console.error(`${app}: neither an App, nor a scene delegate, nor an app delegate`); process.exit(2); }
        // Made in the app's own module, where its types need no module's name (Weather has a type Weather).
        const given = launched.get(app).length ? `UserDefaults.standard.register(defaults: [${launched.get(app).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')}]); return ` : '';
        writeFileSync(join(dir, 'MotuEntry.swift'), `import Foundation\nimport MotuRenderer\n\n@MainActor public let ${name}_motuEntry = ${main ? `MotuIsland(app: { ${given}${main}() })` : scene ? `MotuIsland(sceneDelegate: { ${scene}() }${delegate ? `, appDelegate: { ${delegate}() }` : ''})` : `MotuIsland(appDelegate: { ${delegate}() })`}\n`);
        entries.push(`    "${name}": ${name}_motuEntry,`);
      }
      described.push({ name: as, of: own, uses: [...uses], defines: u.defines, modules: [...linked].map(([m, n]) => `${m}=${n}`), regex: !!(u.app && t.bareSlashRegex), app: !!u.app, coreData: !!(u.app && t.models.length) });
      const quoted = (l) => `[${[...l].map((x) => `"${x}"`).join(', ')}]`;
      // Each package's own name (SwiftPM's would be this one's for all: `packageAccess`): what is a package's is not another's to see.
      targets.push(`app("${as}", of: ${quoted(own)}, uses: ${quoted(uses)}, defines: ${quoted(u.defines)}, modules: ${quoted([...linked].map(([m, n]) => `${m}=${n}`))}, regex: ${!!(u.app && t.bareSlashRegex)}, crypto: ${u.imports.has('CryptoKit') || u.imports.has('Crypto')}, features: ${quoted(['-package-name', u.third ? u.third.replace(/\W/g, '_') : `${name}_app`, ...(u.features ?? []).flatMap((f) => f.split(' ')), ...plugins.flatMap((p) => ['-load-plugin-library', p])])}, without: ${quoted(u.without ?? [])})`);
      // Its bundle: on iOS every resource is at the top of the app's folder.
      for (const r of u.resources) { const model = /^.*\.xcdatamodeld(?=\/|$)/.exec(r)?.[0]; if (model) { packaged.add(model); continue; } if (r.endsWith('.xcstrings')) { catalogs[u.app ? 'unshift' : 'push']({ file: r, table: basename(r, '.xcstrings') }); continue; } const lproj = /\/([\w-]+\.lproj)\//.exec(r)?.[1]; if (existsSync(r) && (!statSync(r).isDirectory() || r.endsWith('.xcassets'))) { const to = join(bundle, lproj ?? '', basename(r)); cpSync(r, existsSync(to) ? join(bundle, lproj ?? '', `${u.name}~${basename(r)}`) : to, { recursive: true }); } }
    }
    vectors(bundle);
    compileCatalogs(catalogs, bundle);
    writeFileSync(join(bundle, 'Info.plist'), infoPlist(t.info, t.name));
    // The accessors Core Data gives the app's @NSManaged properties at run time (managed-accessors.mjs).
    // A model is in the bundle under its compiled name, for an app that asks for it by that.
    for (const m of new Set([...t.models, ...packaged])) cpSync(m, join(bundle, `${basename(m, '.xcdatamodeld')}.momd`), { recursive: true });
    for (const m of managed) { models.push(m); const dir = join(work, 'Sources', `${m}_Accessors`); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'Accessors.swift'), ''); targets.push(`.target(name: "${m}_Accessors", dependencies: [.product(name: "CoreData", package: "linux-renderer")])`); hostUses.push(`${m}_Accessors`); }
  }
  if (page) {
    const dir = join(work, 'Sources/PageApps'); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'PageApps.swift'), `import MotuRenderer\n${apps.map((a) => `import ${module(a)}`).join('\n')}\n\n@MainActor public let pageApps: [String: MotuIsland] = [\n${entries.map((e) => e.replace(/"(\w+)"/, '"$1.App"')).join('\n')}\n]\n`);
    writeFileSync(join(work, 'page-apps.json'), JSON.stringify(described, null, 1));
    console.log(`for the page: ${apps.map(module).join(', ')}`);
    return;
  }
  const host_ = join(work, 'Sources/AppsHost'); mkdirSync(host_, { recursive: true });
  writeFileSync(join(host_, 'main.swift'), `import MotuRenderer\nimport SwiftUI\n${modules.map((m) => `import ${m}`).join('\n')}\n\nMotuLagoon(registry: [\n${entries.join('\n')}\n]).run()\n`);
  writeFileSync(join(work, 'Package.swift'), `// swift-tools-version:6.0
// Generated by oracle/apps/launch.mjs.
import Foundation
import PackageDescription

let engine: Package.Dependency = ProcessInfo.processInfo.environment["MOTU_OPENSWIFTUI"].flatMap { $0.isEmpty ? nil : Package.Dependency.package(path: $0) }
    ?? .package(url: "https://github.com/Scorbutics/OpenSwiftUI.git", branch: "linux/text")
let aliases = [${Object.entries(aliases).map(([k, v]) => `"${k}=${v}"`).join(', ')}].flatMap { ["-module-alias", $0] }
// What Foundation and SwiftUI bring on iOS (units.mjs).
func implicit(_ without: [String]) -> [String] { [${implicitImports.map((m) => `"${m}"`).join(', ')}].filter { !without.contains($0) }.flatMap { ["-Xfrontend", "-import-module", "-Xfrontend", $0] } + [${solverLimits.map((f) => `"${f}"`).join(', ')}] }
func app(_ name: String, of own: [String], uses: [String], defines: [String], modules: [String], regex: Bool, crypto: Bool, features: [String], without: [String]) -> Target {
    .target(name: name, dependencies: own.map { .target(name: $0) } + (uses + ["MotuRenderer"]).map { .product(name: $0, package: "linux-renderer") } + (crypto ? [.product(name: "Crypto", package: "swift-crypto")] : []), packageAccess: false, swiftSettings: [
        .swiftLanguageMode(.v5), .unsafeFlags(aliases + modules.flatMap { ["-module-alias", $0] } + implicit(without) + defines.map { "-D\\($0)" } + (regex ? ["-enable-bare-slash-regex"] : []) + features + ["-parse-as-library", "-suppress-warnings", "-Xfrontend", "-entry-point-function-name", "-Xfrontend", name + "_main"]),
    ])
}
let package = Package(
    name: "AppsOnLinux",
    dependencies: [.package(path: "${renderer}"), engine, .package(url: "https://github.com/apple/swift-crypto.git", from: "3.8.0")],
    targets: [
        ${targets.join(',\n        ')},
        .executableTarget(name: "AppsHost", dependencies: [${[...modules, ...hostUses].map((a) => `"${a}"`).join(', ')}, .product(name: "SwiftUI", package: "linux-renderer"), .product(name: "MotuRenderer", package: "linux-renderer")], swiftSettings: [.unsafeFlags(aliases)]),
    ],
    swiftLanguageModes: [.v5]
)
`);
  let log = '';
  const swift = (...a) => { const r = spawnSync('swift', ['build', '--package-path', work, '--manifest-cache', 'local', ...a, '-Xswiftc', '-disable-incremental-imports', ...(process.env.MOTU_APP_OPTIMIZE ? ['-Xswiftc', '-O', '-Xswiftc', '-gnone', '-Xcc', '-O2', '-Xcxx', '-O2', '-Xcc', '-g0', '-Xcxx', '-g0'] : [])], { encoding: 'utf8', maxBuffer: 1 << 30, env: process.env }); log += r.stdout + r.stderr; writeFileSync(join(work, 'build.log'), log);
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

/** A picture an asset catalog has as a PDF, as an SVG beside it (poppler's), or a PNG, which the engine draws in its place. */
function vectors(bundle) {
  for (const file of readdirSync(bundle, { recursive: true }).filter((f) => /\.imageset\/[^/]+\.pdf$/i.test(f))) {
    const pdf = join(bundle, file), made = spawnSync('pdftocairo', ['-svg', '-f', '1', '-l', '1', pdf, `${pdf}.svg`], { encoding: 'utf8' });
    // Masks and filters are not drawn from an SVG here: a picture of the page, three pixels to a point.
    if (made.status === 0 && /<(?:filter|mask|image)\b/.test(readFileSync(`${pdf}.svg`, 'utf8'))) spawnSync('pdftocairo', ['-png', '-transp', '-singlefile', '-r', '216', '-f', '1', '-l', '1', pdf, pdf]);
    if (made.status !== 0) console.error(`${file}: not drawn, ${made.error?.message ?? made.stderr.trim()}`);
  }
}

/** The app's host, started beside its resources: `ask` answers a message, or null once the host has died or hung. */
async function start(work, app) {
  refuse([app]);
  const name = module(app), bundle = join(work, 'bundles', name), exe = join(bundle, 'AppsHost');
  // Beside its resources, as in an iOS bundle: Bundle.main is the executable's folder. A link of its
  // own, so that the process's path is there.
  rmSync(exe, { force: true });
  const built = join(work, '.build/debug/AppsHost'); try { linkSync(built, exe); } catch { copyFileSync(built, exe); }
  const catalogs = readdirSync(bundle).filter((f) => f.endsWith('.xcassets')).map((f) => join(bundle, f)).join(':');
  // The app's own fonts, by the names inside them (iOS: UIAppFonts).
  const fonts = readdirSync(bundle).filter((f) => /\.(ttf|otf)$/i.test(f)).map((f) => join(bundle, f)).join(':');
  const port = 19100 + (process.pid % 800);
  // A home of its own, empty: a fresh install, whose defaults and documents no other app's host shares.
  const home = join(work, 'homes', `${name}-${process.pid}`); rmSync(home, { recursive: true, force: true }); mkdirSync(home, { recursive: true });
  // An app is compared with one drawn in iOS's own font: the open font takes that one's widths and lines. (The oracle's
  // cases are drawn in the open font on both sides, and take none of this.) An open font of one width, where installed.
  const mono = ['Regular', 'Bold'].map((w) => `/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-${w}.ttf`).filter((f) => existsSync(f));
  const text = { OPENSWIFTUI_FONT_METRICS: process.env.OPENSWIFTUI_FONT_METRICS ?? join(repo, 'oracle/metrics/system-font.json'), ...(mono.length ? { OPENSWIFTUI_FONT_MONOSPACED: process.env.OPENSWIFTUI_FONT_MONOSPACED ?? mono.join(':') } : {}) };
  // Its temporary folder is its own too (an app group's is in it here): a launch finds nothing of the last one's.
  const tmp = join(home, 'tmp'); mkdirSync(tmp, { recursive: true });
  // (MOTU_APP_ARGUMENTS: what an app's own UI tests launch it with, `-ui-testing --mock-data`.)
  const child = spawn(exe, (process.env.MOTU_APP_ARGUMENTS ?? '').split(' ').filter(Boolean), { cwd: bundle, env: { ...process.env, HOME: home, TMPDIR: tmp, CFFIXED_USER_HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'), XDG_CACHE_HOME: join(home, '.cache'), MOTU_RENDERER_PORT: String(port), OPENSWIFTUI_ASSET_CATALOGS: catalogs, OPENSWIFTUI_FONTS: fonts, OPENSWIFTUI_SYMBOLS: process.env.OPENSWIFTUI_SYMBOLS ?? join(repo, 'examples/ios-samples/symbols/symbols.json'), ...text } });
  let log = ''; let gone = null; child.stdout.on('data', (d) => log += d); child.stderr.on('data', (d) => log += d);
  const exited = new Promise((ok) => child.on('exit', (code, signal) => { gone = signal ?? code; ok(); }));
  const until = async (test, ms) => { const t = Date.now(); while (!test()) { if (gone !== null || Date.now() - t > ms) return false; await new Promise((r) => setTimeout(r, 20)); } return true; };
  // (A crash's backtrace takes a while to write: it is waited for.)
  const stop = async () => { if (/Backtracing from/.test(log)) await until(() => /Backtrace took/.test(log), 90000); child.kill('SIGKILL'); await exited; rmSync(home, { recursive: true, force: true }); };
  if (!await until(() => log.includes('MOTU_RENDERER_READY'), 60000)) { console.error(`${app}: the host did not start\n${log.slice(-600)}`); await stop(); process.exit(2); }
  const ws = new WebSocket(`ws://127.0.0.1:${port}`); const answers = new Map(); let seq = 0;
  // A live frame is acknowledged, as a page that drew it does: the host stops drawing at a few that are not, and its clock with it.
  ws.binaryType = 'arraybuffer';
  const drawn = (bytes) => { const b = Buffer.from(bytes); if (b.toString('latin1', 0, 4) === 'MOTF') ws.send(JSON.stringify({ type: 'ack', frame: JSON.parse(b.toString('utf8', 8, 8 + b.readUInt32BE(4))).frame })); };
  ws.onmessage = (m) => { if (typeof m.data !== 'string') return drawn(m.data); const j = JSON.parse(m.data); if (j.seq !== undefined) answers.set(j.seq, j); };
  await new Promise((ok) => { ws.onopen = ok; ws.onerror = ok; });
  // A crash is said by the first line the runtime prints; the host then takes its time to write the backtrace.
  const crash = () => log.match(/^.*Fatal error.*$|^.*(?:Program crashed|Signal \d+).*$/m)?.[0]?.trim() ?? null;
  const ask = async (msg, ms = 90000) => { const s = ++seq; ws.send(JSON.stringify({ type: 'app', ...msg, seq: s }));
    await until(() => answers.has(s) || crash(), ms);
    return answers.get(s) ?? null; };
  return { name, ask, stop, log: () => log, why: () => crash() ?? (gone !== null ? `exited (${gone})` : 'no answer') };
}

function readable(nodes) { return nodes.map((n) => `${n.clickable ? '[' + n.text + ']' : n.text}`).join(' | ').replace(/\n/g, ' '); }

/** A finger from one point to another in a fifth of a second, live: down (held there for `held` ms), moved each frame, lifted. */
async function drag(host, [x0, y0, x1, y1], held = 0, rest = 0, scale = 3) {
  const at = (i) => ({ x: (x0 + (x1 - x0) * i / 12) * scale, y: (y0 + (y1 - y0) * i / 12) * scale });
  await host.ask({ type: 'stream', slot: 'app', on: true });
  const finger = async (m) => { const a = await host.ask({ action: 'pointer', slot: 'app', ...m }, 20000); if (a?.type === 'error') throw new Error(a.message); await new Promise((ok) => setTimeout(ok, 16)); };
  await finger({ phase: 'down', id: 1, ...at(0) });
  // It answers while it waits: a held finger is a move to where it is.
  for (const until = Date.now() + held; Date.now() < until;) await finger({ phase: 'move', pointers: [{ id: 1, ...at(0) }] });
  for (let i = 1; i <= 12; i++) await finger({ phase: 'move', pointers: [{ id: 1, ...at(i) }] });
  // (At least four times: a page slow to draw would be told once, and what follows a finger would think it still moves.)
  for (let n = 0, until = Date.now() + rest; rest && (n < 4 || Date.now() < until); n++) await finger({ phase: 'move', pointers: [{ id: 1, ...at(12) }] });
  await finger({ phase: 'up', id: 1, ...at(12) });
  await host.ask({ type: 'stream', slot: 'app', on: false });
}

function fingerPath([, does, text], nodes) {
  const node = nodes.find((n) => n.text === text) ?? nodes.find((n) => n.text?.startsWith(text));
  if (!node?.bounds) return null;
  const [left, top, width, height] = node.bounds.map((v) => v / 3), x = left + width / 2, y = top + height / 2;
  if (does === 'swipe left far') return { path: [370, y, 40, y], held: 0 };
  return { path: [x, y, x + { press: 0, 'swipe left': -90, 'swipe right': 90}[does], y], held: does === 'press' ? 900 : 0 };
}

async function shoot(work, app, out, taps) {
  const host = await start(work, app);
  mkdirSync(out, { recursive: true });
  const end = async (rc) => { await host.stop(); writeFileSync(join(out, 'log.txt'), host.log()); process.exit(rc); };
  let shot = 0, last = [];
  for (let msg of [{ action: 'launch', activity: host.name, ...(process.env.MOTU_APP_DEVICE && { device: JSON.parse(process.env.MOTU_APP_DEVICE) }) }, ...taps.map((text) => { const [into, typed] = text.split(':='); const drag = /^\((drag|carry) (\d+),(\d+) (\d+),(\d+)\)$/.exec(text); if (drag) return { action: 'drag', path: drag.slice(2).map(Number), wait: drag[1] === 'carry' ? 1200 : 400 /* as AppShots holds it */ }; const finger = FINGER.exec(text); if (finger) return { action: 'finger', finger, text }; return text === '(swipe)' ? { action: 'swipe' } : text === '=\\n' ? { action: 'key', key: 'enter' } : text.startsWith('=') ? { action: 'text', text: text.slice(1) } : typed === undefined ? { action: 'tap', text } : { action: 'type', into, text: typed }; })]) {
    // `[n]`: the n-th control of the last screen, for one that says nothing.
    const nth = msg.action === 'tap' && /^\[(\d+)\]$/.exec(msg.text);
    if (nth) msg = { action: 'tap', node: last.filter((n) => n.clickable)[nth[1]]?.id };
    if (msg.action === 'finger') {
      const found = fingerPath(msg.finger, last);
      if (!found) { console.error(`${app}: nothing says ${msg.finger[2]}`); await end(1); }
      await drag(host, found.path, found.held, 100);
      msg = { action: 'state', text: msg.text };
    }
    if (msg.action === 'drag') { await drag(host, msg.path, msg.wait, 200); msg = { action: 'state', text: msg.path.join(',') }; }
    const look = { picture: true, play: Number(process.env.MOTU_APP_PLAY ?? 2) };
    let a = await host.ask({ ...look, ...msg });
    // An app's own wait on its first screen passes by the clock, not by the frames asked for: the recording on iOS looks
    // seconds after the launch, past a splash of 1.35 (flight-log).
    if (a?.png && msg.action === 'launch') { await new Promise((ok) => setTimeout(ok, 2500)); const { ms, timing } = a; a = await host.ask({ ...look, action: 'state' }); if (a?.png) Object.assign(a, { ms, timing }); }
    if (!a) { console.error(`${app}: ${host.why()} at ${msg.action} ${msg.text ?? ''}`); await end(1); }
    if (!a.png) { console.error(`${app}: ${msg.action} ${msg.text ?? ''}: ${a.message ?? a.error ?? JSON.stringify(a).slice(0, 400)}`); await end(1); }
    writeFileSync(join(out, `${shot}.png`), Buffer.from(a.png, 'base64'));
    writeFileSync(join(out, `${shot}.json`), JSON.stringify(last = a.semantics.nodes, null, 1));
    // What was drawn, item by item (MOTU_APP_INSPECT=1).
    if (process.env.MOTU_APP_INSPECT) writeFileSync(join(out, `${shot}.items.json`), JSON.stringify(a.inspect, null, 1));
    console.log(`${shot++} ${msg.action} ${msg.text ?? ''} (${a.ms} ms: engine ${Math.round(a.timing.engine)}, draw ${Math.round(a.timing.draw)}, encode ${Math.round(a.timing.encode)}): ${readable(a.semantics.nodes)}`);
  }
  await end(0);
}

/** Taps everything it can reach, breadth first, for `seconds`: each screen is known by its controls, and pictured
 *  once. Says what stopped the app (each again from a fresh start, to say whether it always does), what did
 *  nothing, and what time did not allow. */
async function walk(work, app, out, seconds) {
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  const deadline = Date.now() + seconds * 1000;
  let host = await start(work, app);
  const report = { app, screens: [], crashes: [], still: [], untyped: [], refused: [], slow: [], said: {}, left: 0 };
  const seen = new Map(); const queue = [];
  const plain = (t) => (t ?? '').replace(/\d+/g, '0').replace(/\s+/g, ' ').slice(0, 60);
  const key = (a) => [...new Set(a.semantics.nodes.filter((n) => n.clickable || n.role === 'heading').map((n) => plain(n.text)))].sort().join('|') || plain(a.semantics.nodes.map((n) => n.text).join('|'));
  // A control by its text and which of those with that text it is.
  const controls = (a) => { const count = new Map(); return a.semantics.nodes.filter((n) => n.clickable && !n.disabled).map((n) => {
    const nth = count.get(n.text) ?? 0; count.set(n.text, nth + 1); return { text: n.text, nth }; }); };
  // (`fill`: types the same into every field. A number: a title may be one, and an amount must be.)
  const fill = { text: '(fills in the fields)', nth: 0, fill: true };
  // A finger down the screen puts a sheet away: what is behind one (an app's first steps) is a screen too.
  const swipe = { text: '(swipes down)', nth: 0, swipe: true };
  const fields = (a) => a.semantics.nodes.filter((n) => n.editable && !n.disabled);
  const tap = async (a, c, play) => {
    if (c.fill) { let last = { missing: true }; for (const [i, { id, text }] of fields(a).entries()) { last = await host.ask({ action: 'type', node: id, text: '12', picture: true, play: 0.1 }, 60000); if (!last?.semantics) return last;
      // What was typed is in the field, or something is (a password's dots, an amount's format): not what was there.
      const now = fields(last)[i]; if (now && now.text === text && !/1|•/.test(now.text)) report.untyped.push(plain(text) || `field ${i + 1}`); } return last; }
    if (c.swipe) return await host.ask({ action: 'swipe', picture: true, play }, 60000);
    const n = a.semantics.nodes.filter((n) => n.clickable && n.text === c.text)[c.nth];
    return n ? await host.ask({ action: 'tap', node: n.id, picture: true, play }, 60000) : { missing: true }; };
  // From a fresh start each time: what an app keeps in its own globals outlives a relaunch in one process.
  let used = false;
  const go = async (path) => { if (used) { heard(); await host.stop(); host = await start(work, app); } used = true; let a = await host.ask({ action: 'launch', activity: host.name, picture: true, play: 1.2 }, 60000);
    // What can be touched nowhere is a splash, or waits for something: it is given two seconds more, twice.
    for (let more = 0; more < 2 && a?.semantics && !controls(a).length && !fields(a).length; more++) { await new Promise((r) => setTimeout(r, 1000)); a = await host.ask({ action: 'state', picture: true, play: 1 }, 60000) ?? null; }
    for (const c of path) { if (!a?.semantics) return a; a = await tap(a, c, 0.5); } return a; };
  const said = (path) => path.map((c) => c.text.replace(/\n/g, ' ').slice(0, 40) + (c.nth ? `#${c.nth + 1}` : '')).join(' > ');
  const add = (a, path) => { const filled = path.at(-1)?.fill; const k = (filled ? 'filled|' : '') + key(a); if (seen.has(k)) return; seen.set(k, true);
    const n = report.screens.length; writeFileSync(join(out, `${n}.png`), Buffer.from(a.png, 'base64'));
    report.screens.push({ n, path: said(path), says: readable(a.semantics.nodes).slice(0, 400), size: a.png.length });
    // Of rows alike (a long list's), three stand for all.
    const alike = new Map(); const mine = controls(a).filter((c) => { const same = c.text.split(/[,\n]/).length > 1 ? 'row' + c.text.split(/[,\n]/).length : c.nth > 2 ? c.text : null;
      if (!same) return true; const m = alike.get(same) ?? 0; alike.set(same, m + 1); return m < 3; });
    // A form is filled in first, and explored as it then is; as it was, after.
    if (fields(a).length && !path.some((c) => c.fill)) mine.unshift(fill);
    mine.push(swipe);
    queue[filled ? 'unshift' : 'push']({ path, todo: mine }); };
  // What the host said, each line once and how often, whichever start it was.
  const heard = () => { for (const l of host.log().split('\n')) { const s = l.replace(/^\S+T\S+ /, '').replace(/0x[0-9a-f]+|\d{4,}/g, '#').slice(0, 300); if (s.trim()) report.said[s] = (report.said[s] ?? 0) + 1; } };
  const died = async (path) => { const why = host.why(); heard(); await host.stop(); host = await start(work, app); used = false;
    if (report.crashes.some((c) => c.why === why && why.includes('Fatal'))) return;
    const again = await go(path); const always = !again;
    report.crashes.push({ path: said(path), why: why.slice(0, 300), always });
    if (always) { writeFileSync(join(out, `crash-${report.crashes.length}.txt`), host.log()); await host.stop(); host = await start(work, app); used = false; } };
  const first = await go([]);
  if (!first?.png) { report.crashes.push({ path: '(launch)', why: host.why(), always: true }); } else add(first, []);
  while (queue.length && Date.now() < deadline) {
    const { path, todo } = queue.shift();
    let at = null, here = null;
    while (todo.length && Date.now() < deadline) {
      const c = todo.shift();
      if (!at) { at = await go(path); if (!at) { await died(path); break; } if (!at.png) { report.refused.push(`${said(path)}: back again: ${(at.message ?? at.error ?? (at.missing ? 'not there' : JSON.stringify(at))).slice(0, 200)}`); todo.unshift(c); break; } here = key(at); }
      const next = await tap(at, c, 0.5);
      if (next === null) { await died([...path, c]); at = null; continue; }
      if (next.missing) { at = null; continue; }
      if (next.ms > 1000) report.slow.push({ path: said([...path, c]), ms: next.ms, engine: Math.round(next.timing?.engine ?? 0) });
      if (!next.png) { report.refused.push(`${said([...path, c])}: ${(next.message ?? next.error ?? '').slice(0, 160)}`); continue; }
      // (What is already chosen, a tab or a segment, is left as it is.)
      if (next.png === at.png && !c.swipe && !c.fill && !at.semantics.nodes.filter((n) => n.clickable && n.text === c.text)[c.nth]?.selected) report.still.push(said([...path, c]));
      if (c.fill || key(next) !== here) { if (path.length < 5) add(next, [...path, c]); at = null; } else at = next;
    }
    report.left += todo.length;
  }
  report.left += queue.reduce((n, q) => n + q.todo.length, 0);
  heard(); await host.stop();
  writeFileSync(join(out, 'walk.json'), JSON.stringify(report, null, 1));
  console.log(`${app}: ${report.screens.length} screens, ${report.crashes.length} crashes, ${report.still.length} taps that changed nothing, ${report.refused.length} refused, ${report.left} controls not tapped`);
  for (const c of report.crashes) console.log(`  CRASH ${c.path}${c.always ? '' : ' (not again)'}: ${c.why}`);
  process.exit(report.crashes.length ? 1 : 0);
}
