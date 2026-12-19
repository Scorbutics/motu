#!/usr/bin/env node
// The Apple stubs, generated (docs/proposals/ios-apple-stubs.md, Declarations): for each framework of
// frameworks.json, from the pinned SDK's interface (a capture's sdk-frameworks; never committed), a
// Linux module named as the framework, holding the declarations the mined apps reach.
//
//   node oracle/stubs/generate.mjs --interfaces <sdk-frameworks dir> --apps <mined apps dir> [--only UIKit,GameKit]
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
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const renderer = join(repo, 'swift/linux-renderer');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const interfaces = resolve(opt('--interfaces') ?? '');
const appsDir = opt('--apps') && resolve(opt('--apps'));
const usedOverride = opt('--used') && resolve(opt('--used'));
const only = opt('--only')?.split(',');
const scratch = resolve(opt('--scratch') ?? join(repo, '.scratch-logs/stubs'));
const rounds = Number(opt('--rounds') ?? 40);
const check = args.includes('--check');
// Frameworks with at most this many public types are generated whole.
const WHOLE = 120;
mkdirSync(scratch, { recursive: true });

const tool = join(execFileSync('swift', ['build', '-c', 'release', '--package-path', join(repo, 'oracle/coverage'), '--show-bin-path'], { encoding: 'utf8' }).trim(), 'swiftui-coverage');
if (!existsSync(tool)) { console.error(`build the coverage tool first: swift build -c release --package-path oracle/coverage`); process.exit(2); }

const catalog = JSON.parse(readFileSync(join(here, 'frameworks.json'), 'utf8')).frameworks;
const names = only ?? catalog.filter((f) => !f.equivalent).map((f) => f.name);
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

const run = (cmd, argv, extra = {}) => spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...extra });

for (const name of names) {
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
    const apps = readdirSync(appsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(appsDir, d.name));
    // An app that imports a framework re-exporting this one uses it too (AVFoundation brings AVFAudio).
    const importers = [name, ...catalog.filter((f) => (f.exports ?? []).includes(name)).map((f) => f.name)];
    const usage = run(tool, ['--framework', name, ...importers.flatMap((m) => ['--imports', m]), 'usage', '--inventory', join(work, 'inventory.json'), ...apps]);
    if (usage.status !== 0) { console.error(`${name}: usage failed\n${usage.stderr}`); process.exit(2); }
    used = JSON.parse(usage.stdout);
  }
  // What motu's own code reads (frameworks.json `keep`: the views SwiftUI's UIKitHosting draws).
  for (const id of catalog.find((f) => f.name === name)?.keep ?? []) used[id] = Math.max(used[id] ?? 0, 1);
  writeFileSync(join(work, 'used.json'), JSON.stringify(used));


  // The generated frameworks this one's interface imports, when they are generated already.
  const imported = new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/^(?:@\w+\s+)*import\s+(?:class\s+|struct\s+|enum\s+|protocol\s+)?(\w+)/gm)].map((m) => m[1])));
  const exports = catalog.find((f) => f.name === name)?.exports ?? [];
  for (const e of exports) imported.add(e);
  // An import the interface leaves out (frameworks.json `imports`: Speech's API names AVFAudio's types).
  for (const i of catalog.find((f) => f.name === name)?.imports ?? []) imported.add(i);
  const entry = { name, dependencies: list.filter((f) => f.name !== name && imported.has(f.name)).map((f) => f.name) };
  const at = list.findIndex((f) => f.name === name);
  if (at >= 0) list[at] = entry; else list.push(entry);
  writeList();

  // 3–4. Generate, compile, drop what does not compile, again.
  const out = join(renderer, 'Sources/Device', name); mkdirSync(out, { recursive: true });
  const generated = join(out, `${name}.generated.swift`);
  // What the stub answers and records beyond its empty values: Behaviour.swift, by hand, beside the
  // generated file (knobs, witnesses, callbacks); without one, a Behaviour that answers nothing.
  const fallback = join(out, `${name}.behaviour.generated.swift`);
  if (existsSync(join(out, 'Behaviour.swift'))) rmSync(fallback, { force: true });
  else writeFileSync(fallback, `// Generated by oracle/stubs/generate.mjs: ${name} has no Behaviour.swift (knobs, witnesses), so its stub\n// answers nothing beyond its empty values.\nenum Behaviour {\n    static func call(_ symbol: String, _ arguments: [Any]) {}\n    static func value(_ symbol: String, _ arguments: [Any]) -> Any? { nil }\n}\n`);
  const dropped = new Map();
  let ok = false, summary = '';
  for (let round = 1; round <= rounds; round++) {
    writeFileSync(join(work, 'drop.json'), JSON.stringify([...dropped.keys()]));
    const gen = run(tool, ['--framework', name, 'stubs', '--whole-under', String(WHOLE), ...entry.dependencies.flatMap((d) => [exports.includes(d) ? '--export' : '--import', d]), '--used', join(work, 'used.json'), '--drop', join(work, 'drop.json'), '--map', join(work, 'map.json'), ...files]);
    if (gen.status !== 0) { console.error(`${name}: stubs failed\n${gen.stderr}`); process.exit(2); }
    writeFileSync(generated, gen.stdout);
    summary = gen.stderr.trim();
    const build = run('swift', ['build', '--package-path', renderer, '--scratch-path', join(scratch, '.build'), '--target', name], { env: process.env });
    if (build.status === 0) { ok = true; break; }
    const map = JSON.parse(readFileSync(join(work, 'map.json'), 'utf8'));
    const errors = [...(build.stdout + build.stderr).matchAll(/^(.*?):(\d+):\d+: error: (.*)$/gm)];
    const mine = errors.filter((e) => resolve(e[1]) === generated);
    if (!mine.length) {
      console.error(`${name}: the build failed outside the generated file (round ${round}):\n${errors.slice(0, 10).map((e) => e[0]).join('\n') || (build.stdout + build.stderr).slice(-3000)}`);
      process.exit(2);
    }
    let progress = false;
    for (const [, , line, message] of mine) {
      const n = Number(line);
      // The innermost declaration written on that line: a member before the type around it.
      // (else the nearest declaration written above it).
      const hit = map.filter((r) => r.from <= n && n <= r.to).sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]
        ?? map.filter((r) => r.from <= n).sort((a, b) => b.from - a.from)[0];
      if (!hit) { console.error(`${name}: error on line ${n}, no declaration there: ${message}`); process.exit(2); }
      let id = hit.id.startsWith('extension ') ? hit.id.slice('extension '.length) : hit.id;
      // A type that does not conform: the conformance goes, not the type.
      const conformance = message.match(/^type '([^']+)' does not conform to protocol '([^']+)'/);
      if (conformance && conformance[1].split('.').pop() === id.split('.').pop()) id = `${id}: ${conformance[2].split('.').pop()}`;
      if (!dropped.has(id)) { dropped.set(id, message); progress = true; }
    }
    console.error(`${name}: round ${round}, ${mine.length} error(s), ${dropped.size} dropped`);
    if (!progress) { console.error(`${name}: no progress: ${mine.slice(0, 5).map((e) => e[0]).join('\n')}`); process.exit(2); }
  }
  if (!ok) { console.error(`${name}: still failing after ${rounds} rounds`); process.exit(1); }

  const pin = existsSync(join(interfaces, 'pin.json')) ? JSON.parse(readFileSync(join(interfaces, 'pin.json'), 'utf8')) : null;
  const report = {
    about: `The ${name} stub (swift/linux-renderer/Sources/Device/${name}), generated by oracle/stubs/generate.mjs. used: symbols the mined apps use; dropped: declarations that do not compile on Linux, with the compiler's reason.`,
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
