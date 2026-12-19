#!/usr/bin/env node
// Find what of an app does not compile on LINUX against the engine (oracle role), for an example whose
// Linux host takes an exclusion list (examples/<example>/motu/linux/excluded.json):
//
//   node prune-linux.mjs <example> [--fresh] [--why]
//
// Builds the example's Linux host (its run-renderer.sh, MOTU_LINUX_BUILD_ONLY=1); every source file a
// compiler error names is left out of its module (excluded.json `files`), and every island whose view is
// declared in a file left out, or whose registry entry no longer compiles, out of the Linux registry
// (`islands`; a region's root as its `root <Target>` line, as targets.mjs prints it); then it builds again,
// until the build passes. --fresh starts from an empty list (after an
// engine change, to find what compiles now); --why prints each round's errors. iOS is never affected: it builds and mounts everything.
//
// The app is never edited, nor the engine: an island left out fails stage 1 on Linux, as it should.
// Exits 0 once the build passes, 1 if it fails on something it cannot leave out, 2 on misuse.
// Environment: the engine's, as run-renderer.sh takes it (MOTU_OPENSWIFTUI, MOTU_SKIA, a Swift 6.3 on PATH).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [example, ...flags] = process.argv.slice(2);
const linux = example && join(here, '../../examples', example, 'motu/linux');
const listPath = linux && join(linux, 'excluded.json');
if (!example || !existsSync(listPath)) {
  console.error('usage: prune-linux.mjs <example> [--fresh] [--why]   (an example whose motu/linux has excluded.json)');
  process.exit(2);
}
const sources = join(linux, 'Sources');
const host = 'MotuLagoonLinux';

const list = JSON.parse(readFileSync(listPath, 'utf8'));
if (flags.includes('--fresh')) { list.files = {}; list.islands = []; }
const save = () => {
  for (const m of Object.keys(list.files)) list.files[m] = [...new Set(list.files[m])].sort();
  list.islands = [...new Set(list.islands)].sort();
  writeFileSync(listPath, JSON.stringify(list, null, 2) + '\n');
};

// The islands the lagoon declares (ios/targets.mjs), and where each target's view is declared.
const targets = spawnSync('node', [join(linux, '../ios/targets.mjs')], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
const isRoot = (t) => t.startsWith('root ');
const swiftFiles = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? swiftFiles(p) : n.endsWith('.swift') ? [p] : [];
});
const declaredIn = (target) => {
  const [module, view] = target.replace(/^root /, '').split('.');
  const dir = join(sources, module);
  if (!existsSync(dir)) return null;
  const decl = new RegExp(`^\\s*(public\\s+|internal\\s+)?struct\\s+${view}\\b`, 'm');
  const file = swiftFiles(dir).find((f) => decl.test(readFileSync(f, 'utf8')));
  return file ? { module, file: relative(dir, file) } : null;
};
const leaveOutIslands = () => {
  for (const t of targets) {
    const d = declaredIn(t);
    if (d && (list.files[d.module] ?? []).includes(d.file)) list.islands.push(t);
  }
};

for (let round = 1; round <= 12; round++) {
  leaveOutIslands();
  save();
  const run = spawnSync(join(linux, 'run-renderer.sh'), [], {
    encoding: 'utf8', maxBuffer: 1 << 30, env: { ...process.env, MOTU_LINUX_BUILD_ONLY: '1' },
  });
  const output = `${run.stdout}\n${run.stderr}`;
  if (run.status === 0) {
    const n = Object.values(list.files).flat().length;
    const left = (root) => `${list.islands.filter((t) => isRoot(t) === root).length} of ${targets.filter((t) => isRoot(t) === root).length}`;
    console.error(`prune-linux ${example}: the build passes (round ${round}): ${n} file(s), ${left(false)} island(s), ${left(true)} root(s) left out`);
    process.exit(0);
  }
  // Only the example's own sources (the app's, motu's wrappers, the registry): never the engine's.
  const escaped = sources.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const errors = [...output.matchAll(new RegExp(`${escaped}/([^/\\s]+)/([^:\\s]+\\.swift):(\\d+):\\d+: error:`, 'g'))];
  let named = 0;
  // Why (--why): each round's first errors, to tell an engine gap from what leaving a file out cascades.
  if (flags.includes('--why')) {
    const seen = new Set();
    for (const l of output.split('\n')) {
      const m = l.match(new RegExp(`${escaped}/(.+?:\\d+):\\d+: error: (.*)`));
      if (m && !seen.has(m[0])) { seen.add(m[0]); console.error(`  [${round}] ${m[1]}: ${m[2]}`); }
    }
  }
  for (const [, module, file, line] of errors) {
    if (module === host) {
      // The registry: the island whose entry holds the line.
      if (file !== 'Registry.generated.swift') continue;
      const lines = readFileSync(join(sources, host, file), 'utf8').split('\n');
      for (let i = Number(line) - 1; i >= 0; i--) {
        const m = lines[i].match(/^ {4}"([^"]+)": Motu(Island|Root)\(/);
        const entry = m && (m[2] === 'Root' ? `root ${m[1]}` : m[1]);
        if (m) { if (!list.islands.includes(entry)) { list.islands.push(entry); named++; } break; }
      }
      continue;
    }
    list.files[module] ??= [];
    if (!list.files[module].includes(file)) { list.files[module].push(file); named++; }
  }
  if (!named) {
    console.error(output.split('\n').filter((l) => /error:/.test(l)).slice(0, 30).join('\n'));
    console.error(`prune-linux ${example}: the build fails on something that cannot be left out`);
    save();
    process.exit(1);
  }
  console.error(`prune-linux ${example}: round ${round}, ${named} more left out`);
}
console.error(`prune-linux ${example}: still failing after 12 rounds`);
process.exit(1);
