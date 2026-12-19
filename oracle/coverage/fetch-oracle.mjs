#!/usr/bin/env node
// Fetch one oracle capture (oracle role), once, into oracle/coverage/.runs/<run>:
//
//   node fetch-oracle.mjs <capture-run> [--repo owner/name]
//
// What ios-oracle.yml recorded on the pinned image: ios-oracle-<example>/ (the recordings) and
// sdk-interfaces/ (SwiftUI's interfaces, pin.json). From the capture's release, oracle-<run> (kept as
// long as the repository: what every engine score is judged against), else from the run's artifacts
// (kept 90 days; captures from before the release existed). Prints the folder. Exits 2 if neither has it.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const repo = argv.includes('--repo') ? argv[argv.indexOf('--repo') + 1] : 'Scorbutics/motu';
const run = argv.find((a) => /^\d+$/.test(a));
if (!run) { console.error('usage: fetch-oracle.mjs <capture-run> [--repo owner/name]'); process.exit(2); }
const dir = join(here, '.runs', run);
// What every capture has; an example added since (../examples.json) is fetched when the capture has it.
const parts = ['sdk-interfaces', 'ios-oracle-ios-hello', 'ios-oracle-ios-samples'];
const examples = Object.keys(JSON.parse(readFileSync(join(here, '..', 'examples.json'), 'utf8')).examples);
// And the other devices' captures (../devices.json: the iPad's ios-oracle-ios-samples-ipad).
const devices = Object.keys(JSON.parse(readFileSync(join(here, '..', 'devices.json'), 'utf8')).devices);
const optional = [...examples.map((e) => `ios-oracle-${e}`), ...devices.map((d) => `ios-oracle-ios-samples-${d}`)].filter((p) => !parts.includes(p));
const have = () => parts.every((p) => existsSync(join(dir, p))) && optional.every((p) => existsSync(join(dir, p)) || existsSync(join(dir, `.absent-${p}`)));
if (!have()) {
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, '.release');
  try {
    execFileSync('gh', ['release', 'download', `oracle-${run}`, '-R', repo, '-D', tmp, '--clobber'], { stdio: 'ignore' });
    for (const f of readdirSync(tmp).filter((f) => f.endsWith('.tar.gz'))) execFileSync('tar', ['-xzf', join(tmp, f), '-C', dir]);
  } catch {
    for (const p of [...parts, ...optional]) {
      if (existsSync(join(dir, p))) continue;
      try { execFileSync('gh', ['run', 'download', run, '-R', repo, '-n', p, '-D', join(dir, p)], { stdio: 'ignore' }); } catch {}
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  // An example the capture predates: noted, so it is not asked for again.
  for (const p of optional) if (!existsSync(join(dir, p))) writeFileSync(join(dir, `.absent-${p}`), '');
  if (!have()) { console.error(`fetch-oracle: capture ${run} has no release oracle-${run} nor artifacts ${parts.join(', ')}`); process.exit(2); }
}
console.log(dir);
