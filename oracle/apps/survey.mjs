// node survey.mjs <apps dir> <capture dir> <out.json> [owner/name …]: how far each real app is from
// compiling on Linux, and what stops it. No Mac.
//
// Each app of ../coverage/apps.txt that is an iOS app and not held out (held-out.json) is type-checked
// whole: its Xcode target's own files and Swift version, against the engine and the Apple stubs the
// samples host built (examples/ios-samples/motu/linux/.build). It gets what an app gets on iOS or in our
// hosts: Combine, Observation and AppleAdditions with Foundation, no Objective-C names (objc-free.mjs),
// `os(iOS)` true, the classes Xcode generates for its Core Data models and the names for its asset
// catalogs, and its own local packages as modules (compiled even with errors).
//
// A module that is not there is replaced by an empty one, so the rest of the app is still checked: what
// it was used for comes out as unknown names. Each error is then given a cause:
//   the framework whose public interface declares the unknown name (the capture's sdk-interfaces and
//   sdk-frameworks), a third-party module, Foundation or the language on Linux, or `cascade`: an error
//   on a line, or about a type, that another cause already explains.
// ERROR COUNTS ARE A LOWER BOUND: the compiler stops looking inside an expression it cannot type.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripped } from '../../swift/linux-renderer/objc-free.mjs';
import { appTargets, walk } from './xcode.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const [appsDir, capture, outFile, ...only] = process.argv.slice(2);
if (!outFile) { console.error('usage: node survey.mjs <apps dir> <capture dir> <out.json> [owner/name …]'); process.exit(2); }
const held = JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8'));
const skip = new Set([...held.apps, ...held.notIOS]);
for (const a of only) if (held.apps.includes(a)) { console.error(`${a} is held out`); process.exit(2); }
const apps = readFileSync(join(here, '../coverage/apps.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).filter((a) => !skip.has(a) && (!only.length || only.includes(a)));

// The samples host's build: its flags for a real app (Wiggles), its modules, its macros.
const build = join(repo, 'examples/ios-samples/motu/linux/.build/host');
const modules = join(build, 'debug/Modules');
const manifest = readFileSync(join(build, 'debug.yaml'), 'utf8');
const at = manifest.indexOf('"-module-name","Wiggles"');
if (at < 0) { console.error('the samples host is not built (examples/ios-samples/motu/linux/run-renderer.sh)'); process.exit(2); }
const args = JSON.parse(manifest.slice(manifest.lastIndexOf('args: ', at) + 6, manifest.indexOf('\n', at)));
const swiftc = args[0];
const shared = [];
for (let i = 1; i < args.length; i++) {
  if (args[i] === '-Xcc') { shared.push('-Xcc', args[++i]); continue; }
  if (args[i].startsWith('-I/')) shared.push(args[i]);
  if (args[i] === '-load-plugin-executable') { shared.push('-Xfrontend', args[i], '-Xfrontend', args[i + 2]); i += 2; }
}
shared.push('-I', modules, '-Xfrontend', '-load-plugin-executable', '-Xfrontend', join(build, 'debug/SwiftDataMacros-tool#SwiftDataMacros'));
// What an app's imports bring on iOS and not yet on Linux, given here so that what is behind is seen:
// Foundation (SwiftUI, UIKit and Combine re-export it), URLSession (Foundation's own on iOS, in
// FoundationNetworking on Linux), @FetchRequest (SwiftUI's on iOS, in motu's CoreData module). OUR HOSTS
// DO NOT GIVE THE LAST TWO: each is an implicit import to add there.
for (const m of ['Foundation', 'FoundationNetworking', 'CoreData', 'Observation', 'AppleAdditions', 'MotuCombine']) shared.push('-Xfrontend', '-import-module', '-Xfrontend', m);
shared.push('-module-alias', 'Combine=MotuCombine', '-module-alias', 'os=MotuOS', '-module-alias', 'OSLog=MotuOSLog', '-module-alias', 'CryptoKit=Crypto', '-module-alias', 'QuartzCore=MotuQuartzCore', '-module-alias', 'ImageIO=MotuImageIO', '-parse-as-library', '-DDEBUG', '-suppress-warnings');

const toolchain = resolve(dirname(swiftc), '../lib/swift/linux');
const have = new Set(['Combine', 'CryptoKit', 'os', 'OSLog', 'QuartzCore', 'ImageIO', 'Swift', 'Glibc', 'CoreFoundation', ...readdirSync(modules).filter((f) => f.endsWith('.swiftmodule')).map((f) => f.slice(0, -12)),
  ...readdirSync(toolchain).filter((f) => f.endsWith('.swiftmodule')).map((f) => f.slice(0, -12))]);

// Which frameworks declare a name publicly.
const declares = new Map(); const appleModules = new Set(['WatchConnectivity', 'WatchKit', 'CoreFoundation', 'os', 'ObjectiveC', 'Darwin', 'Accelerate', 'MessageUI', 'EventKit', 'Contacts', 'ContactsUI', 'CoreNFC', 'FamilyControls', 'ManagedSettings', 'DeviceActivity', 'HealthKit', 'MediaPlayer', 'VisionKit', 'AppKit', 'Cocoa', 'NaturalLanguage', 'RealityKit', 'SceneKit', 'SpriteKit', 'ARKit', 'IOKit', 'MetricKit', 'AdSupport', 'AppTrackingTransparency', 'CoreTelephony', 'SystemConfiguration', 'CoreBluetooth', 'FoundationModels', 'Translation', 'ImagePlayground', 'Metal', 'MetalKit', 'JavaScriptCore', 'CoreML', 'UserNotificationsUI', 'ManagedSettingsUI', 'FileProvider', 'CommonCrypto', 'CoreServices', 'MobileCoreServices', 'Messages', 'IntentsUI', 'NotificationCenter', 'CoreLocationUI', 'VideoToolbox', 'StoreKitTest', 'XCTest']);
for (const dir of ['sdk-interfaces', 'sdk-frameworks']) for (const f of readdirSync(join(capture, dir))) {
  const m = /^(\w+)\.(swiftinterface|synthesized\.swift)$/.exec(f); if (!m) continue;
  const name = m[1] === 'SwiftUICore' ? 'SwiftUI' : m[1]; appleModules.add(name);
  for (const d of readFileSync(join(capture, dir, f), 'utf8').matchAll(/\b(?:class|struct|enum|protocol|typealias|func|var|let|case|actor|macro|associatedtype)\s+`?(\w+)/g)) {
    if (!declares.has(d[1])) declares.set(d[1], new Set()); declares.get(d[1]).add(name);
  }
}

const importLine = /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:public\s+|internal\s+|private\s+|fileprivate\s+|package\s+)?import\s+(?:(?:struct|class|enum|protocol|func|var|let|typealias)\s+)?(\w+)/gm;
const run = (cmd, a, options) => new Promise((done) => execFile(cmd, a, { maxBuffer: 1 << 28, ...options }, (error, stdout, stderr) => done({ code: error ? error.code ?? 1 : 0, signal: error?.signal, stdout, stderr })));
// The driver's flags as its frontend takes them (what -Xfrontend carries, and -Xcc, which both take).
const frontend = (flags) => { const out = []; for (let i = 0; i < flags.length; i++) { if (flags[i] === '-Xfrontend') continue; out.push(flags[i]); } return [...out, '-target', 'x86_64-unknown-linux-gnu']; };
const id = (s) => s.replace(/\W/g, '_').replace(/^(\d)/, '_$1');

/** The names Xcode generates for an asset catalog's colours and images (Xcode 15). */
function assetNames(catalogs) {
  const names = { colorset: new Set(), imageset: new Set() };
  for (const c of catalogs) walk(c, (p, dir) => { const m = dir && /([^/]+)\.(colorset|imageset)$/.exec(p); if (m) names[m[2]].add(m[1]); });
  const symbol = (n) => { const w = n.split(/[^A-Za-z0-9]+/).filter(Boolean); if (!w.length) return null; const s = w.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x[0].toLowerCase() + x.slice(1))).join(''); return /^\d/.test(s) ? '_' + s : s; };
  return { colors: [...new Set([...names.colorset].map(symbol))].filter(Boolean), images: [...new Set([...names.imageset].map(symbol))].filter(Boolean) };
}

const missingName = [
  /cannot find (?:type |operator )?'([^']+)' in scope/, /has no member '([^']+)'/, /unknown attribute '([^']+)'/,
  /no macro named '([^']+)'/, /'([^']+)' is not a member type/, /has no dynamic member '([^']+)'/,
];

async function survey(app) {
  const root = join(appsDir, app.replace('/', '__'));
  const projects = []; walk(root, (p, dir) => { if (!dir) return; if (/\/(Pods|Carthage)$/.test(p)) return false; if (p.endsWith('.xcodeproj')) { projects.push(p); return false; } });
  const target = projects.flatMap(appTargets).sort((a, b) => b.swiftFiles.length - a.swiftFiles.length)[0];
  if (!target) return { app, error: 'no iOS application target' };
  const work = join(appsDir, '../survey', app.replace('/', '__')); rmSync(work, { recursive: true, force: true }); mkdirSync(join(work, 'modules'), { recursive: true });
  const rewriting = { objc: 0, osIOS: 0 };
  const copy = (files, dir) => files.map((f, i) => {
    let text = readFileSync(f, 'utf8');
    const free = stripped(text); if (free !== null) { rewriting.objc++; text = free; }
    // A framework's submodule (`import os.log`, `import UIKit.UIDevice`): the framework.
    text = text.replace(/^(\s*(?:@\w+\s+)*import\s+\w+)\.\w+[ \t]*$/gm, '$1');
    const ios = text.replace(/^(\s*#(?:else)?if\b.*)$/gm, (l) => l.replace(/\bos\(iOS\)/g, 'canImport(UIKit)').replace(/\btargetEnvironment\(simulator\)/g, 'canImport(UIKit)')); if (ios !== text) { rewriting.osIOS++; text = ios; }
    mkdirSync(dir, { recursive: true }); const to = join(dir, `${i}~${basename(f)}`); writeFileSync(to, text); return to;
  });
  const imports = (files) => { const s = new Map(); for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(importLine)) s.set(m[1], (s.get(m[1]) ?? 0) + 1); return s; };

  // The app's local packages: each Sources/<Module>.
  const local = new Map();
  walk(root, (p, dir) => { if (!dir) { if (basename(p) !== 'Package.swift') return; const src = join(dirname(p), 'Sources'); if (!existsSync(src)) return;
    for (const m of readdirSync(src, { withFileTypes: true })) if (m.isDirectory()) { const files = []; walk(join(src, m.name), (f, d) => { if (!d && f.endsWith('.swift')) files.push(f); }); if (files.length) local.set(m.name, files); } } });
  const units = [...local].map(([name, files]) => ({ name, files: copy(files, join(work, name)) }));
  // What SwiftPM generates for a package's resources.
  for (const u of units) if (u.files.some((f) => /\bBundle\.module\b|bundle: \.module/.test(readFileSync(f, 'utf8')))) { const f = join(work, u.name, 'Bundle~module.swift'); writeFileSync(f, 'import Foundation\nextension Bundle { static let module = Bundle.main }\n'); u.files.push(f); }
  const main = { name: id(target.name), files: copy(target.swiftFiles, join(work, id(target.name))), app: true };
  units.push(main);
  for (const m of target.models) { const out = join(main.files.length ? dirname(main.files[0]) : work, `${basename(m, '.xcdatamodeld')}~CoreData.swift`); try { execFileSync(join(build, 'debug/motu-coredata-codegen-tool'), [m, out], { stdio: 'ignore' }); if (existsSync(out)) main.files.push(out); } catch { rewriting.modelFailed = (rewriting.modelFailed ?? 0) + 1; } }
  for (const u of units) u.imports = imports(u.files);

  const localNames = new Set(units.map((u) => u.name)); const missing = {};
  for (const u of units) for (const [m, n] of u.imports) if (!have.has(m) && !localNames.has(m)) (missing[m] ??= { files: 0, apple: appleModules.has(m) }).files += n;
  writeFileSync(join(work, 'empty.swift'), '');
  for (const m of Object.keys(missing)) await run(swiftc, ['-emit-module', '-parse-as-library', '-module-name', m, '-emit-module-path', join(work, 'modules', `${m}.swiftmodule`), join(work, 'empty.swift')]);

  // Imported modules first.
  const order = []; const visit = (u, seen = new Set()) => { if (order.includes(u) || seen.has(u)) return; seen.add(u); for (const m of u.imports.keys()) { const d = units.find((x) => x.name === m && x !== u); if (d) visit(d, seen); } if (!order.includes(u)) order.push(u); };
  visit(main);
  const assets = assetNames(target.assets);
  const own = new Set(); for (const u of order) for (const f of u.files) for (const d of readFileSync(f, 'utf8').matchAll(/\b(?:class|struct|enum|protocol|typealias|func|var|let|case|actor)\s+`?(\w+)/g)) own.add(d[1]);
  const errors = []; const unchecked = []; let crashed = null; const t0 = Date.now();
  for (const u of order) {
    // Swift 6 apps too are read as Swift 5: concurrency checks are not what stops them on Linux.
    const flags = [...shared, '-swift-version', '5', '-I', join(work, 'modules'), '-module-name', u.name, ...target.conditions.split(/\s+/).filter((c) => /^\w+$/.test(c)).map((c) => `-D${c}`)];
    if (target.bareSlashRegex) flags.push('-enable-bare-slash-regex');
    // One unit, going on after errors: in batches the compiler stops at the first file that fails, and
    // the rest reads as clean.
    flags.push('-Xfrontend', '-solver-expression-time-threshold=8');
    const whole = ['-wmo', '-continue-building-after-errors'];
    let r = u.app ? await run(swiftc, [...flags, ...whole, '-typecheck', ...u.files], { timeout: 150000 })
      : await run(swiftc, [...flags, ...whole, '-emit-module', '-Xfrontend', '-experimental-allow-module-with-compiler-errors', '-emit-module-path', join(work, 'modules', `${u.name}.swiftmodule`), ...u.files], { timeout: 400000 });
    // The compiler crashed, or took too long, on the whole: each file by itself, so that a file it cannot
    // finish hides no other. Those are `unchecked`, not clean.
    const failed = (x) => /Stack dump|please submit a bug report/i.test(x.stderr) || !!x.signal;
    if (failed(r)) {
      if (u.app) {
        const each = await Promise.all([0, 1].map(async (k) => { const out = []; for (let i = k; i < u.files.length; i += 2) {
          const one = await run(swiftc.replace(/swiftc$/, 'swift-frontend'), ['-frontend', '-typecheck', ...frontend(flags), '-primary-file', u.files[i], ...u.files.filter((_, j) => j !== i)], { timeout: 60000 });
          if (failed(one)) unchecked.push(u.files[i].replace(work + '/', '')); out.push(one); } return out; }));
        r = { code: 1, stdout: r.stdout, stderr: [r, ...each.flat()].map((x) => x.stderr).join('\n') };
      } else crashed = `${u.name}: ${r.signal ?? 'compiler crash'}`;
    }
    writeFileSync(join(work, `${u.name}.log`), r.stderr + r.stdout);
    const seen = new Set();
    for (const m of (r.stderr + r.stdout).matchAll(/^(\/[^\n:]+|<unknown>):(\d+):(\d+): error: (.*)$/gm)) { const k = m[0]; if (seen.has(k)) continue; seen.add(k); errors.push({ unit: u.name, file: m[1].replace(work + '/', ''), line: +m[2], message: m[4] }); }
    if (!u.app && !existsSync(join(work, 'modules', `${u.name}.swiftmodule`))) crashed ??= `${u.name}: no module emitted`;
    // It failed and said nothing of a file: nothing was checked, so nothing is clean.
    if (r.code && !seen.size && !unchecked.length) unchecked.push(...u.files.map((f) => f.replace(work + '/', '')));
    if (r.code && !seen.size) crashed ??= `${u.name}: ${(r.stderr + r.stdout).split('\n').filter((l) => /error/.test(l))[0] ?? 'failed'}`;
  }

  // Causes. A name the app itself declares is not missing: its declaration failed (cascade).
  const inApp = new Set([...order.flatMap((u) => [...u.imports.keys()]), 'SwiftUI']);
  for (const e of errors) {
    const m = missingName.map((r) => r.exec(e.message)).find(Boolean); const name = m?.[1].replace(/\(.*/, '').split('.').pop();
    if (/Objective-C runtime|'#selector'|'#keyPath'|@objc/.test(e.message)) { e.cause = 'Objective-C runtime'; continue; }
    if (!name) { e.cause = 'other'; continue; }
    e.name = name;
    const type = /(?:value of )?type '([^']+)' has no/.exec(e.message)?.[1]?.replace(/<.*/, '').split('.').pop();
    if (type && assets.colors.includes(name) | assets.images.includes(name) && /Color|Image|ShapeStyle|View/.test(type)) { e.cause = 'asset symbol'; continue; }
    if (own.has(name) && !type) { e.cause = 'cascade'; continue; }
    // A member is its type's framework's; `os` is OSLog's other name.
    const typed = type && !own.has(type) ? [...(declares.get(type) ?? [])].filter((f) => /^(UI|NS)[A-Z]/.test(type) ? f !== 'SwiftUI' : true) : [];
    const from = typed.length ? (typed.includes('UIKit') && /^UI/.test(type) ? ['UIKit'] : typed) : [...(declares.get(name) ?? [])];
    const absent = from.filter((f) => missing[f] || (f === 'OSLog' && missing.os));
    e.cause = type && own.has(type) && !from.length ? 'cascade'
      : absent.length ? absent[0] : from.includes('SwiftUI') ? 'SwiftUI' : from.find((f) => inApp.has(f)) ?? (from.includes('UIKit') ? 'UIKit' : from[0]) ?? 'unknown';
    if (type) e.type = type;
  }
  const named = new Set(errors.filter((e) => !['other', 'cascade'].includes(e.cause)).map((e) => `${e.file}:${e.line}`));
  for (const e of errors) if (e.cause === 'other' && [-2, -1, 0, 1, 2].some((d) => named.has(`${e.file}:${e.line + d}`))) e.cause = 'cascade';
  const files = order.reduce((a, u) => a + u.files.length, 0);
  const bad = new Set(errors.map((e) => e.file));
  return { app, target: target.name, swift: target.swift, files, filesWithErrors: bad.size, clean: files - new Set([...bad, ...unchecked]).size, lines: order.reduce((a, u) => a + u.files.reduce((b, f) => b + readFileSync(f, 'utf8').split('\n').length, 0), 0),
    localModules: order.filter((u) => !u.app).map((u) => u.name), missing, rewriting, bridging: !!target.bridging, objc: target.objc.length, seconds: Math.round((Date.now() - t0) / 1000), crashed, unchecked, errors };
}

const queue = [...apps]; const results = [];
const save = () => writeFileSync(outFile, JSON.stringify([...results].sort((a, b) => a.app.localeCompare(b.app)), null, 1));
await Promise.all([0, 1, 2].map(async () => {
  for (let a; (a = queue.shift());) {
    const r = await survey(a).catch((e) => ({ app: a, error: String(e.stack ?? e) })); results.push(r); save();
    console.log(`${r.app.padEnd(42)} ${r.error ? 'ERROR ' + r.error.split('\n')[0] : `files ${String(r.clean).padStart(3)}/${String(r.files).padEnd(3)} clean · errors ${String(r.errors.length).padStart(4)} · ${r.seconds}s${r.unchecked.length ? ` · UNCHECKED ${r.unchecked.length}` : ''} · missing ${Object.keys(r.missing).join(', ') || '-'}${r.crashed ? ` · CRASH ${r.crashed}` : ''}`}`);
  }
}));
