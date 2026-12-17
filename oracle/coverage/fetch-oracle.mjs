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
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const repo = argv.includes('--repo') ? argv[argv.indexOf('--repo') + 1] : 'Scorbutics/motu';
const run = argv.find((a) => /^\d+$/.test(a));
if (!run) { console.error('usage: fetch-oracle.mjs <capture-run> [--repo owner/name]'); process.exit(2); }
const dir = join(here, '.runs', run);
const parts = ['sdk-interfaces', 'ios-oracle-ios-hello', 'ios-oracle-ios-samples'];
const have = () => parts.every((p) => existsSync(join(dir, p)));
if (!have()) {
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, '.release');
  try {
    execFileSync('gh', ['release', 'download', `oracle-${run}`, '-R', repo, '-D', tmp, '--clobber'], { stdio: 'ignore' });
    for (const f of readdirSync(tmp).filter((f) => f.endsWith('.tar.gz'))) execFileSync('tar', ['-xzf', join(tmp, f), '-C', dir]);
  } catch {
    for (const p of parts) {
      if (existsSync(join(dir, p))) continue;
      try { execFileSync('gh', ['run', 'download', run, '-R', repo, '-n', p, '-D', join(dir, p)], { stdio: 'ignore' }); } catch {}
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  if (!have()) { console.error(`fetch-oracle: capture ${run} has no release oracle-${run} nor artifacts ${parts.join(', ')}`); process.exit(2); }
}
console.log(dir);
