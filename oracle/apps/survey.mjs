// node survey.mjs <apps dir> <capture dir> <out.json> [owner/name …]: how far each real app is from
// compiling on Linux, and what stops it. No Mac.
//
// Each app of ../coverage/apps.txt that is an iOS app and not held out (held-out.json) is type-checked
// whole: its Xcode target's own files and Swift version, against the engine and the Apple stubs the
// samples host built (examples/ios-samples/motu/linux/.build). It gets what an app gets on iOS or in our
// hosts: Combine, Observation and AppleAdditions with Foundation, no Objective-C names (objc-free.mjs),
// `os(iOS)` true, the classes Xcode generates for its Core Data models and the names for its asset
// catalogs, and its own local packages as modules (compiled even with errors). So are the third-party
// packages and pods it imports, from their own sources at the versions it asks for (packages.mjs; cloned
// into <apps dir>/../packages, none of their code or manifests run): their errors count as the app's, for
// it does not compile without them.
//
// A module that is not there is replaced by an empty one, so the rest of the app is still checked: what
// it was used for comes out as unknown names. Each error is then given a cause:
//   the framework whose public interface declares the unknown name (the capture's sdk-interfaces and
//   sdk-frameworks), a third-party module, Foundation or the language on Linux, or `cascade`: an error
//   on a line, or about a type, that another cause already explains.
// ERROR COUNTS ARE A LOWER BOUND: the compiler stops looking inside an expression it cannot type.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offline } from '../../swift/linux-renderer/apps/macros.mjs';
import { identifier, moduleMap, aliases, appUnits, implicitImports, solverLimits } from '../../swift/linux-renderer/apps/units.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
// `--held-out` in place of the names: the held-out apps, once, at the end. Counts only: no file is written,
// no error, name or cause is shown, so that nothing can be fixed from it.
const [appsDir, capture, outFile, ...asked] = process.argv.slice(2);
const final = asked.length === 1 && asked[0] === '--held-out';
if (!outFile) { console.error('usage: node survey.mjs <apps dir> <capture dir> <out.json> [owner/name …]'); process.exit(2); }
const held = JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8'));
const only = final ? held.apps : asked;
const skip = new Set([...(final ? [] : held.apps), ...held.notIOS]);
if (!final) for (const a of only) if (held.apps.includes(a)) { console.error(`${a} is held out`); process.exit(2); }
const listed = readFileSync(join(here, '../coverage/apps.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
// One asked for by name need not be listed: the unseen ones are not (docs/ios-app-survey.md).
const apps = (only.length ? only : listed).filter((a) => !skip.has(a));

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
// Foundation's own macros (#Predicate, #bundle), as SwiftPM gives them.
shared.push('-plugin-path', resolve(dirname(swiftc), '../lib/swift/host/plugins'));
shared.push('-I', modules, '-Xfrontend', '-load-plugin-executable', '-Xfrontend', join(build, 'debug/SwiftDataMacros-tool#SwiftDataMacros'));
// What an app's imports bring on iOS and not yet on Linux, given here so that what is behind is seen:
// Foundation (SwiftUI, UIKit and Combine re-export it), URLSession (Foundation's own on iOS, in
// FoundationNetworking on Linux), @FetchRequest (SwiftUI's on iOS, in motu's CoreData module). OUR HOSTS
// DO NOT GIVE THE LAST TWO: each is an implicit import to add there.
// SQLite, the system's own: SQLite3 hands its C module on.
for (const c of ['CMotuSQLite', 'CMotuZ']) shared.push('-Xcc', `-fmodule-map-file=${join(repo, `swift/linux-renderer/Sources/${c}/module.modulemap`)}`);
for (const [name, module] of Object.entries(aliases)) shared.push('-module-alias', `${name}=${module}`);
shared.push('-parse-as-library', '-suppress-warnings');

const toolchain = resolve(dirname(swiftc), '../lib/swift/linux');
const have = new Set([...Object.keys(aliases), 'Swift', 'Glibc', 'CoreFoundation', ...readdirSync(modules).filter((f) => f.endsWith('.swiftmodule')).map((f) => f.slice(0, -12)),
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

const run = (cmd, a, options) => new Promise((done) => execFile(cmd, a, { maxBuffer: 1 << 28, ...options }, (error, stdout, stderr) => done({ code: error ? error.code ?? 1 : 0, signal: error?.signal, stdout, stderr })));
// The driver's flags as its frontend takes them (what -Xfrontend carries, and -Xcc, which both take).
const frontend = (flags) => { const out = []; for (let i = 0; i < flags.length; i++) { if (flags[i] === '-Xfrontend') continue; out.push(flags[i]); } return [...out, '-target', 'x86_64-unknown-linux-gnu']; };

const missingName = [
  /cannot find (?:type |operator )?'([^']+)' in scope/, /has no member '([^']+)'/, /unknown attribute '([^']+)'/,
  /no macro named '([^']+)'/, /'([^']+)' is not a member type/, /has no dynamic member '([^']+)'/,
];

async function survey(app) {
  const work = join(appsDir, '../survey', app.replace('/', '__')); rmSync(work, { recursive: true, force: true }); mkdirSync(join(work, 'modules'), { recursive: true });
  const { target, units: order, missing, rewriting, plugins, error } = await appUnits(app, { appsDir, work, have, codegen: join(build, 'debug/motu-coredata-codegen-tool'), swiftc });
  if (error) return { app, error };
  for (const m of Object.keys(missing)) missing[m].apple = appleModules.has(m);
  writeFileSync(join(work, 'empty.swift'), '');
  for (const m of Object.keys(missing)) await run(swiftc, ['-emit-module', '-parse-as-library', '-module-name', m, '-emit-module-path', join(work, 'modules', `${m}.swiftmodule`), join(work, 'empty.swift')]);
  const own = new Set(); for (const u of order) for (const f of u.files) for (const d of readFileSync(f, 'utf8').matchAll(/\b(?:class|struct|enum|protocol|typealias|func|var|let|case|actor)\s+`?(\w+)/g)) own.add(d[1]);
  const compile = (cmd, a, options) => (plugins.length ? run(...offline(cmd, a), options) : run(cmd, a, options));
  const errors = []; const unchecked = []; let crashed = null; const t0 = Date.now();
  const cFlags = order.filter((u) => u.c).flatMap((u) => ['-Xcc', `-fmodule-map-file=${moduleMap(u, join(work, 'maps'))}`, '-Xcc', '-I', '-Xcc', u.c.include]);
  for (const u of order) {
    if (u.c) continue;
    // Swift 6 apps too are read as Swift 5: concurrency checks are not what stops them on Linux.
    const given = [...shared, ...implicitImports.filter((m) => !u.without?.includes(m)).flatMap((m) => ['-Xfrontend', '-import-module', '-Xfrontend', m])];
    const flags = ['-I', join(work, 'modules'), ...given, ...cFlags, '-package-name', u.third ? identifier(u.third) : 'app', ...(u.features ?? []).flatMap((f) => f.split(' ')), '-swift-version', '5', '-module-name', u.name, ...u.defines.map((c) => `-D${c}`)];
    if (target.bareSlashRegex) flags.push('-enable-bare-slash-regex');
    for (const p of plugins) flags.push('-load-plugin-library', p);
    // One unit, going on after errors: in batches the compiler stops at the first file that fails, and
    // the rest reads as clean.
    flags.push('-Xfrontend', '-solver-expression-time-threshold=20', ...solverLimits);
    const whole = ['-wmo', '-continue-building-after-errors'];
    let r = u.app ? await compile(swiftc, [...flags, ...whole, '-typecheck', ...u.files], { timeout: 150000 })
      : await compile(swiftc, [...flags, ...whole, '-emit-module', '-Xfrontend', '-experimental-allow-module-with-compiler-errors', '-emit-module-path', join(work, 'modules', `${u.name}.swiftmodule`), ...u.files], { timeout: 400000 });
    // The compiler crashed, or took too long, on the whole: each file by itself, so that a file it cannot
    // finish hides no other. Those are `unchecked`, not clean.
    const failed = (x) => /Stack dump|please submit a bug report/i.test(x.stderr) || !!x.signal;
    if (failed(r)) {
      if (u.app) {
        const each = await Promise.all([0, 1].map(async (k) => { const out = []; for (let i = k; i < u.files.length; i += 2) {
          const one = await compile(swiftc.replace(/swiftc$/, 'swift-frontend'), ['-frontend', '-typecheck', ...frontend(flags), '-primary-file', u.files[i], ...u.files.filter((_, j) => j !== i)], { timeout: 60000 });
          if (failed(one)) unchecked.push(u.files[i].replace(work + '/', '')); out.push(one); } return out; }));
        r = { code: 1, stdout: r.stdout, stderr: [r, ...each.flat()].map((x) => x.stderr).join('\n') };
      } else crashed = `${u.name}: ${r.signal ?? 'compiler crash'}`;
    }
    writeFileSync(join(work, `${u.name}.log`), r.stderr + r.stdout);
    const seen = new Set();
    for (const m of (r.stderr + r.stdout).matchAll(/^(\/[^\n:]+|<unknown>|macro expansion @\w+):(\d+):(\d+): error: (.*)$/gm)) { const k = m[0]; if (seen.has(k)) continue; seen.add(k); errors.push({ unit: u.name, ...(u.third && { third: true }), file: m[1].replace(work + '/', ''), line: +m[2], message: m[4] }); }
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
  // The app's own files; its packages' are counted apart.
  const mine = order.filter((u) => !u.third); const files = mine.reduce((a, u) => a + u.files.length, 0);
  const bad = new Set(errors.filter((e) => !e.third).map((e) => e.file));
  return { app, target: target.name, swift: target.swift, files, filesWithErrors: bad.size, clean: files - new Set([...bad, ...unchecked.filter((f) => mine.some((u) => f.startsWith(`${u.name}/`)))]).size, lines: order.reduce((a, u) => a + u.files.reduce((b, f) => b + readFileSync(f, 'utf8').split('\n').length, 0), 0),
    localModules: order.filter((u) => !u.app && !u.third).map((u) => u.name), packages: Object.fromEntries(order.filter((u) => u.third).map((u) => [u.name, { from: u.third, files: u.files.length, errors: errors.filter((e) => e.unit === u.name).length }])), missing, rewriting, bridging: !!target.bridging, objc: target.objc.length, seconds: Math.round((Date.now() - t0) / 1000), crashed, unchecked, errors };
}

const queue = [...apps]; const results = [];
const save = () => final || writeFileSync(outFile, JSON.stringify([...results].sort((a, b) => a.app.localeCompare(b.app)), null, 1));
await Promise.all([0, 1, 2].map(async () => {
  for (let a; (a = queue.shift());) {
    const r = await survey(a).catch((e) => ({ app: a, error: String(e.stack ?? e) })); results.push(r); save();
    if (final) {
      console.log(r.error ? `${a.padEnd(28)} could not be checked` : `${a.padEnd(28)} files ${r.clean}/${r.files} clean · errors ${r.errors.filter((e) => !e.third).length} · packages ${Object.values(r.packages).filter((p) => !p.errors).length}/${Object.keys(r.packages).length} clean · unchecked files ${r.unchecked.length} · modules missing ${Object.keys(r.missing).length}${r.crashed ? ' · a module did not compile' : ''}`);
      continue;
    }
    console.log(`${r.app.padEnd(42)} ${r.error ? 'ERROR ' + r.error.split('\n')[0] : `files ${String(r.clean).padStart(3)}/${String(r.files).padEnd(3)} clean · errors ${String(r.errors.filter((e) => !e.third).length).padStart(4)}${Object.keys(r.packages).length ? ` + packages ${Object.entries(r.packages).map(([k, p]) => `${k} ${p.errors}`).join(', ')}` : ''} · ${r.seconds}s${r.unchecked.length ? ` · UNCHECKED ${r.unchecked.length}` : ''} · missing ${Object.keys(r.missing).join(', ') || '-'}${r.crashed ? ` · CRASH ${r.crashed}` : ''}`}`);
  }
}));
