#!/usr/bin/env node
// The Apple stubs, generated (docs/proposals/ios-apple-stubs.md, Declarations): for each framework of
// frameworks.json, from the pinned SDK's interface (a capture's sdk-frameworks; never committed), a
// Linux module named as the framework, holding the declarations the mined apps reach.
//
//   node oracle/stubs/generate.mjs --interfaces <sdk-frameworks dir> --apps <mined apps dir>[,<dir of the packages they use>] [--only UIKit,GameKit]
//   node oracle/stubs/generate.mjs --check --interfaces oracle/stubs/test --used oracle/stubs/test/used.json --only Gadget
//     (--check: the generator's own test, on a made-up framework; leaves nothing behind)
//
// 1. inventory: the interface's public symbols, by the coverage tool's ids (`--framework`);
// 2. usage: how often the mined apps use each, in the files that import the framework (never a
//    held-out app: they are measured, not mined);
// 3. stubs: the declarations used, the types they name, motu's bodies (Stubs.swift);
// 4. Linux: the module is compiled; a declaration that does not compile (it names a type Linux does
//    not have, or one left out) is dropped and written down with the compiler's reason, until it does.
//
// Writes swift/linux-renderer/Sources/Device/<F>/<F>.generated.swift, the manifest's list of them
// (swift/linux-renderer/Package.swift) and oracle/stubs/<F>.json (what was kept, what was dropped and why).
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const renderer = join(repo, 'swift/linux-renderer');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const interfaces = resolve(opt('--interfaces') ?? '');
const appsDir = opt('--apps')?.split(',').map((d) => resolve(d));
const usedOverride = opt('--used') && resolve(opt('--used'));
const only = opt('--only')?.split(',');
const scratch = resolve(opt('--scratch') ?? join(repo, '.scratch-logs/stubs'));
const rounds = Number(opt('--rounds') ?? 40);
const check = args.includes('--check');
// `--host <linux package>`: compile in a host's own build (examples/ios-samples/motu/linux), which has the
// engine built already; for the frameworks built on SwiftUI.
const hostPackage = opt('--host');
// Frameworks with at most this many public types are generated whole: all of them. What the mined apps use left most of
// ten unseen apps short of a member or a type (docs/ios-app-survey.md).
const WHOLE = 2000;
mkdirSync(scratch, { recursive: true });

const tool = join(execFileSync('swift', ['build', '-c', 'release', '--package-path', join(repo, 'oracle/coverage'), '--show-bin-path'], { encoding: 'utf8' }).trim(), 'swiftui-coverage');
if (!existsSync(tool)) { console.error(`build the coverage tool first: swift build -c release --package-path oracle/coverage`); process.exit(2); }

const catalog = JSON.parse(readFileSync(join(here, 'frameworks.json'), 'utf8')).frameworks;
const names = only ?? catalog.filter((f) => !f.equivalent && !f.hand).map((f) => f.name);
// The list of generated modules lives in the manifest itself, between markers (SwiftPM caches a
// manifest by its text).
const manifest = join(renderer, 'Package.swift');
const BEGIN = '// BEGIN generated stubs\n', END = '// END generated stubs\n';
const list = [...readFileSync(manifest, 'utf8').split(BEGIN)[1].split(END)[0].matchAll(/Stubbed\(name: "(\w+)", dependencies: (\[[^\]]*\])\)/g)]
  .map((m) => ({ name: m[1], dependencies: JSON.parse(m[2]) }));
const writeList = () => {
  const text = readFileSync(manifest, 'utf8');
  const [head, rest] = text.split(BEGIN);
  const tail = rest.split(END)[1];
  const body = list.sort((a, b) => a.name.localeCompare(b.name)).map((f) => `    Stubbed(name: "${f.name}", dependencies: ${JSON.stringify(f.dependencies).replace(/,/g, ', ')}),\n`).join('');
  writeFileSync(manifest, head + BEGIN + body + END + tail);
};

// The held-out apps are never mined.
const heldOut = new Set(JSON.parse(readFileSync(join(repo, 'oracle/apps/held-out.json'), 'utf8')).apps.map((a) => a.replace('/', '__')));
const minedApps = (appsDir ?? []).flatMap((dir) => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !heldOut.has(d.name)).map((d) => join(dir, d.name)));
// The words, and the argument labels, the apps' Swift files write.
const words = new Set(), labels = new Set();
const read = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!e.name.startsWith('.')) read(join(dir, e.name)); continue; }
    if (!e.isFile() || !e.name.endsWith('.swift')) continue;
    const text = readFileSync(join(dir, e.name), 'utf8');
    for (const [w] of text.matchAll(/\b[A-Za-z_]\w*\b/g)) words.add(w);
    // A label is written at a call, or before the parameter's own name where a method is overridden.
    for (const m of text.matchAll(/\b([A-Za-z_]\w*)(?=\s*:|\s+[a-z_]\w*\s*:)/g)) labels.add(m[1]);
  }
};
if (!usedOverride) minedApps.forEach(read);

// The module a framework is on Linux (Package.swift, `module`).
const byHand = (f) => !!catalog.find((c) => c.name === f)?.hand;
const moduleOf = (f) => (['QuartzCore', 'ImageIO'].includes(f) ? `Motu${f}` : f);
const run = (cmd, argv, extra = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...extra });

for (const name of names) {
  if (byHand(name)) { console.error(`${name}: written by hand (frameworks.json hand)`); process.exit(2); }
  const files = [`${name}.swiftinterface`, `${name}.synthesized.swift`].map((f) => join(interfaces, f)).filter(existsSync);
  if (!files.length) { console.error(`${name}: no interface in ${interfaces}`); continue; }
  const work = join(scratch, name); mkdirSync(work, { recursive: true });

  // 1–2. What the mined apps use.
  let used;
  if (usedOverride) used = JSON.parse(readFileSync(usedOverride, 'utf8'));
  else {
    if (!appsDir) { console.error('--apps <dir of the mined apps> (oracle/coverage/mine.sh clones them)'); process.exit(2); }
    const inventory = run(tool, ['--framework', name, 'inventory', ...files]);
    if (inventory.status !== 0) { console.error(`${name}: inventory failed\n${inventory.stderr}`); process.exit(2); }
    writeFileSync(join(work, 'inventory.json'), inventory.stdout);
    // An app that imports a framework re-exporting this one uses it too (AVFoundation brings AVFAudio).
    const importers = [name, ...catalog.filter((f) => (f.exports ?? []).includes(name)).map((f) => f.name)];
    const usage = run(tool, ['--framework', name, ...importers.flatMap((m) => ['--imports', m]), 'usage', '--inventory', join(work, 'inventory.json'), ...minedApps]);
    if (usage.status !== 0) { console.error(`${name}: usage failed\n${usage.stderr}`); process.exit(2); }
    used = JSON.parse(usage.stdout);
  }
  // The count needs the receiver's type, which `window.rootViewController = …` does not show: a member of
  // a type the stub has anyway is kept too when the apps write its name (and its labels).
  const named = (types) => {
    if (usedOverride) return 0;
    const has = (t) => t && (types.has(t) || words.has(t.split('.')[0]));
    let more = 0;
    for (const s of JSON.parse(readFileSync(join(work, 'inventory.json'), 'utf8'))) {
      if ((used[s.id] ?? 0) > 0 || !s.owner || !has(s.owner)) continue;
      const parts = s.id.match(/\(([^)]*)\)$/)?.[1].split(':').filter((l) => l && l !== '_') ?? [];
      if (s.name !== 'init' && s.name !== 'subscript' && !words.has(s.name)) continue;
      if (!parts.every((l) => labels.has(l))) continue;
      used[s.id] = 1; more++;
    }
    return more;
  };
  // What motu's own code reads (frameworks.json `keep`: the views SwiftUI's UIKitHosting draws).
  for (const id of catalog.find((f) => f.name === name)?.keep ?? []) used[id] = Math.max(used[id] ?? 0, 1);
  writeFileSync(join(work, 'used.json'), JSON.stringify(used));


  // The generated frameworks this one's interface imports, when they are generated already.
  const imported = new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/^(?:@\w+\s+)*import\s+(?:class\s+|struct\s+|enum\s+|protocol\s+)?(\w+)/gm)].map((m) => m[1])));
  const exports = catalog.find((f) => f.name === name)?.exports ?? [];
  for (const e of exports) imported.add(e);
  // An import the interface leaves out (frameworks.json `imports`: Speech's API names AVFAudio's types).
  for (const i of catalog.find((f) => f.name === name)?.imports ?? []) imported.add(i);
  // What motu's own files beside the generated one import: a build that starts from nothing needs it said.
  const beside = join(here, '../../swift/linux-renderer/Sources/Device', name);
  if (existsSync(beside)) for (const f of readdirSync(beside)) if (f.endsWith('.swift') && !f.endsWith('.generated.swift')) for (const m of readFileSync(join(beside, f), 'utf8').matchAll(/^(?:@\w+\s+)*(?:public\s+)?import\s+(?:class\s+|struct\s+|enum\s+|protocol\s+)?(\w+)/gm)) imported.add(m[1]);
  // An Objective-C framework re-exports what its headers import (MapKit brings CoreLocation).
  const reexported = new Set([...(catalog.find((f) => f.name === name)?.imports ?? []), ...files.filter((f) => f.endsWith('.synthesized.swift')).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/^import\s+(\w+)/gm)].map((m) => m[1]))]);
  const swiftUI = !!catalog.find((f) => f.name === name)?.swiftUI;
  const entry = { name, dependencies: list.filter((f) => f.name !== name && imported.has(f.name)).map((f) => f.name) };
  const at = list.findIndex((f) => f.name === name);
  if (swiftUI) entry.dependencies.push('SwiftUI');
  if (at >= 0) list[at] = entry; else list.push(entry);
  writeList();

  // simd's vectors and matrices, by motu's own module (hand-written, Apple's is a C one): handed on where the interface imports it.
  const texts = files.map((f) => readFileSync(f, 'utf8'));
  const simd = texts.some((x) => /^import simd\b/m.test(x)) ? '--export' : texts.some((x) => /\b(?:simd|vector|matrix)_\w+/.test(x)) ? '--import' : null;

  // 3–4. Generate, compile, drop what does not compile, again.
  const out = join(renderer, 'Sources/Device', name); mkdirSync(out, { recursive: true });
  const generated = join(out, `${name}.generated.swift`);
  // What the stub answers and records beyond its empty values: Behaviour.swift, by hand, beside the
  // generated file (knobs, witnesses, callbacks); without one, a Behaviour that answers nothing.
  const fallback = join(out, `${name}.behaviour.generated.swift`);
  if (existsSync(join(out, 'Behaviour.swift'))) rmSync(fallback, { force: true });
  else writeFileSync(fallback, `// Generated by oracle/stubs/generate.mjs: ${name} has no Behaviour.swift (knobs, witnesses), so its stub\n// answers nothing beyond its empty values.\nenum Behaviour {\n    static func call(_ symbol: String, _ arguments: [Any]) {}\n    static func value(_ symbol: String, _ arguments: [Any]) -> Any? { nil }\n}\n`);
  // (`leave`: what motu declares itself, AppleAdditions.)
  const dropped = new Map((catalog.find((f) => f.name === name)?.leave ?? []).map((id) => [id, 'motu declares it (frameworks.json leave)']));
  // The generated frameworks it sees: those it imports, and what they import.
  const reachable = (from, seen = new Set()) => { for (const d of from) if (!seen.has(d)) { seen.add(d); reachable(list.find((f) => f.name === d)?.dependencies ?? [], seen); } return [...seen]; };
  const generate = () => {
    writeFileSync(join(work, 'used.json'), JSON.stringify(used));
    writeFileSync(join(work, 'drop.json'), JSON.stringify([...dropped.keys()]));
    return run(tool, ['--framework', name, 'stubs', '--whole-under', String(WHOLE), ...(swiftUI ? ['--import', 'SwiftUI'] : []), ...reachable(entry.dependencies.filter((d) => d !== 'SwiftUI')).flatMap((d) => ['--external', join(renderer, 'Sources/Device', d, byHand(d) ? `${d}.swift` : `${d}.generated.swift`)]), ...entry.dependencies.filter((d) => d !== 'SwiftUI').flatMap((d) => [exports.includes(d) || reexported.has(d) ? '--export' : '--import', moduleOf(d)]), reexported.size || files.some((f) => f.endsWith('.synthesized.swift')) ? '--export' : '--import', 'MotuCoreGraphics', ...(simd ? [simd, 'MotuSimd'] : []), '--used', join(work, 'used.json'), '--drop', join(work, 'drop.json'), '--map', join(work, 'map.json'), ...files]);
  };
  // `members` (frameworks.json): what motu adds inside a class, where a subclass can override it; written on
  // the class's own line, so the map's lines hold.
  const withMembers = (text) => Object.entries(catalog.find((f) => f.name === name)?.members ?? {}).reduce((t, [type, own]) => t.replace(new RegExp(`^(.*\\bclass ${type}\\b[^{\\n]*\\{)$`, 'm'), (l) => `${l} ${own.join('; ')}`), adopted(based(ownRaw(text))));
  // An enum whose raw values its interface leaves out: Swift's own (the case's name, its number), as asking for one by a raw
  // value nobody knows would ask itself again, for ever.
  const ownRaw = (text) => { let raw = false; return text.split('\n').map((l) => {
    if (/^\s*(?:@\w+ )*public (?:indirect )?(?:enum|struct|class|extension)\b/.test(l)) raw = /\benum \w+: (?:Swift\.)?(?:String|U?Int\d*)\b/.test(l);
    return raw && /^\s*public (?:init\?\(rawValue: [\w.]+\) \{ self = Stub\.answer|var rawValue: [\w.]+ \{ get \{ Stub\.answer)/.test(l) ? l.replace(/\S.*/, '// (Its raw value is not in the interface: Swift\'s own.)') : l; }).join('\n'); };
  // `adopts` (frameworks.json): a class whose delegate methods its subclasses override, as Objective-C's class answers for
  // the protocols it adopts: each protocol's defaults, written in the class too (at the protocol's own line).
  const adopted = (text) => {
    const adopts = Object.entries(catalog.find((f) => f.name === name)?.adopts ?? {}); if (!adopts.length) return text;
    const lines = text.split('\n');
    for (const [type, protocols] of adopts) {
      const at = lines.findIndex((l) => new RegExp(`\\bopen class ${type}\\b[^{]*\\{$`).test(l)); if (at < 0) continue;
      const own = protocols.flatMap((p) => { const from = lines.indexOf(`extension ${p} {`); return from < 0 ? [] : lines.slice(from + 1, lines.indexOf('}', from)).filter((l) => /^    public func /.test(l)).map((l) => l.trim().replace(/^public func/, 'open func')); });
      lines[at] += ` ${own.join('; ')}`;
    }
    return lines.join('\n');
  };
  // `bases` (frameworks.json): a class that inherits one of Foundation's, which the interface alone cannot be made to.
  const based = (text) => Object.entries(catalog.find((f) => f.name === name)?.bases ?? {}).reduce((t, [type, base]) => t.replace(new RegExp(`^(open class ${type}) \\{\\n(.*_stubValues.*\\n)    public init\\(\\) \\{\\}\\n`, 'm'), `$1: ${base}, @unchecked Sendable {\n$2    public convenience init() { self.init(string: "") }\n`), text);
  // The members kept by name bring the types they name, whose own members are then kept by name.
  for (let pass = 1; pass <= 4; pass++) {
    const gen = generate();
    if (gen.status !== 0) { console.error(`${name}: stubs failed\n${gen.stderr}`); process.exit(2); }
    if (gen.stderr.includes('(whole)')) break;
    const more = named(new Set(JSON.parse(readFileSync(join(work, 'map.json'), 'utf8')).map((m) => m.id.replace(/^extension /, ''))));
    console.error(`${name}: ${more} more symbol(s) used by name`);
    if (!more) break;
  }
  let ok = false, summary = '';
  for (let round = 1; round <= rounds; round++) {
    const gen = generate();
    if (gen.status !== 0) { console.error(`${name}: stubs failed\n${gen.stderr}`); process.exit(2); }
    writeFileSync(generated, withMembers(gen.stdout));
    summary = gen.stderr.trim();
    // Its own manifest cache: Compute's manifest names its headers by absolute path, and the shared cache
    // would hand this checkout's path to every other build of the engine.
    const build = run('swift', ['build', '--manifest-cache', 'local', '--package-path', hostPackage ?? renderer, '--scratch-path', hostPackage ? join(hostPackage, '.build/host') : join(scratch, '.build'), '--target', moduleOf(name), ...(hostPackage ? ['-Xswiftc', '-disable-incremental-imports'] : [])], { env: process.env });
    if (build.status === 0) { ok = true; break; }
    const map = JSON.parse(readFileSync(join(work, 'map.json'), 'utf8'));
    const errors = [...(build.stdout + build.stderr).matchAll(/^(.*?):(\d+):\d+: error: (.*)$/gm)];
    const mine = errors.filter((e) => resolve(e[1]) === generated);
    if (!mine.length) {
      console.error(`${name}: the build failed outside the generated file (round ${round}):\n${errors.slice(0, 10).map((e) => e[0]).join('\n') || (build.stdout + build.stderr).slice(-3000)}`);
      process.exit(2);
    }
    copyFileSync(generated, join(work, `round-${round}.swift`));
    let progress = false;
    const hits = [], again = new Set(), conformances = new Set();
    for (const [, , line, message] of mine) {
      const n = Number(line);
      // The innermost declaration written on that line: a member before the type around it.
      // (else the nearest declaration written above it).
      const hit = map.filter((r) => r.from <= n && n <= r.to).sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]
        ?? map.filter((r) => r.from <= n).sort((a, b) => b.from - a.from)[0];
      // (A line of no declaration: the consequence of another error, or no progress at all, said below.)
      if (!hit) { hits.push(`${line}: no declaration: ${message}`); continue; }
      // An extension that does not compile goes; the type it extends stays.
      let id = hit.id;
      // Two printings of one declaration (a type's own and an extension's): the first stays.
      if (/^invalid redeclaration of /.test(message) && (!dropped.has(`again: ${id}`) || again.has(id))) { again.add(id); id = `again: ${id}`; }
      // A type that does not conform: the conformance goes, not the type.
      // (So does one the class above it has here already: MTKView's to CALayerDelegate, which is UIView's.)
      const conformance = message.match(/^type '([^']+)' does not conform to protocol '([^']+)'/) ?? message.match(/^redundant conformance of '([^']+)' to protocol '([^']+)'/);
      // (Hashable and Comparable are Equatable: one that is not Equatable is not them either.)
      if (conformance && conformance[1].split('.').pop() === id.replace(/^extension /, '').split('.').pop()) {
        const without = `${id}: ${conformance[2].split('.').pop()}`;
        // Dropped in an earlier round and still asked for (another protocol implies it): the type goes.
        if (!dropped.has(without) || conformances.has(without)) { conformances.add(without); id = without; }
      }
      for (const d of id.endsWith(': Equatable') ? [id, id.replace(/Equatable$/, 'Hashable'), id.replace(/Equatable$/, 'Comparable')] : [id]) if (!dropped.has(d)) { dropped.set(d, message); progress = true; }
      hits.push(`${line}: ${id}: ${message}`);
    }
    writeFileSync(join(work, `errors-${round}.txt`), hits.join('\n'));
    console.error(`${name}: round ${round}, ${mine.length} error(s), ${dropped.size} dropped`);
    if (!progress) { console.error(`${name}: no progress: ${mine.slice(0, 5).map((e) => e[0]).join('\n')}`); process.exit(2); }
  }
  if (!ok) { console.error(`${name}: still failing after ${rounds} rounds`); process.exit(1); }
  // The browser's build (MOTU_WASM) is 32 bits, and its Foundation has no Progress: AppleAdditions has.
  writeFileSync(generated, readFileSync(generated, 'utf8').replaceAll('Foundation.Progress', 'Progress')
    .replace(/^( *)(case \w+ = )9223372036854775807$/gm, '$1#if _pointerBitWidth(_32)\n$1$22147483647\n$1#else\n$&\n$1#endif'));

  const pin = existsSync(join(interfaces, 'pin.json')) ? JSON.parse(readFileSync(join(interfaces, 'pin.json'), 'utf8')) : null;
  const report = {
    about: `The ${name} stub (swift/linux-renderer/Sources/Device/${name}), generated by oracle/stubs/generate.mjs. used: symbols the mined apps use, or name (generate.mjs); dropped: declarations that do not compile on Linux, with the compiler's reason.`,
    pin,
    interfaces: files.map((f) => f.slice(interfaces.length + 1)),
    summary,
    whole: summary.includes('(whole)'),
    used: Object.values(used).filter((n) => n > 0).length,
    dropped: Object.fromEntries([...dropped].sort()),
  };
  if (!check) writeFileSync(join(here, `${name}.json`), JSON.stringify(report, null, 1) + '\n');
  console.log(`${name}: ${summary}; ${dropped.size} dropped; compiles on Linux`);
  if (check) {
    rmSync(out, { recursive: true, force: true });
    list.splice(list.findIndex((f) => f.name === name), 1);
    writeList();
  }
}
