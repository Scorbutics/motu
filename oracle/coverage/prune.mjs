#!/usr/bin/env node
// Prune the generated API cases a compiler rejects (oracle role):
//
//   node prune.mjs ios|linux -- <build command…>
//
// Runs the build; every generated case a compiler error names is excluded for that platform
// (ApiCases/excluded.json), then the build runs again, until it passes or names nothing new.
//   ios     the SDK rejects the case: the generator chose a wrong value. The case is removed.
//   linux   OpenSwiftUI rejects it: the engine lacks the API. The case stays, compiled only off
//           OpenSwiftUI, so the engine shows "no case" and the case fails, as it should.
// Exits 0 once the build passes, 1 if it still fails on something that is not a case, 2 on misuse.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const module = join(here, '../../examples/ios-samples/ApiCases');
// Cases are in Sources/Generated (generate.mjs) and Sources/Agreement (oracle/agreement/generate.mjs).
const dirs = ['Generated', 'Agreement'];
const fileOf = (name) => dirs.map((d) => join(module, 'Sources', d, `${name}.swift`)).find((f) => existsSync(f));
const excludedPath = join(module, 'excluded.json');
const [platform, dashes, ...build] = process.argv.slice(2);
if (!['ios', 'linux'].includes(platform) || dashes !== '--' || !build.length) {
  console.error('usage: prune.mjs ios|linux -- <build command…>');
  process.exit(2);
}

for (let round = 1; round <= 8; round++) {
  const run = spawnSync(build[0], build.slice(1), { encoding: 'utf8', maxBuffer: 1 << 30, shell: false });
  const output = `${run.stdout}\n${run.stderr}`;
  if (run.status === 0) { console.error(`prune ${platform}: the build passes (round ${round})`); process.exit(0); }
  const names = new Set([...output.matchAll(/(?:Generated|Agreement)\/((?:Case|Agreement)_\w+)\.swift:\d+:\d+: error:/g)].map((m) => m[1]));
  const idOf = JSON.parse(readFileSync(join(module, 'cases.json'), 'utf8'));
  const byName = Object.fromEntries(Object.entries(idOf).map(([id, name]) => [name, id]));
  const ids = [...names].map((n) => byName[n]).filter(Boolean);
  if (!ids.length) {
    console.error(output.split('\n').filter((l) => /error:/.test(l)).slice(0, 30).join('\n'));
    console.error(`prune ${platform}: the build fails on something that is not a case`);
    process.exit(1);
  }
  const excluded = existsSync(excludedPath) ? JSON.parse(readFileSync(excludedPath, 'utf8')) : { ios: [], linux: [] };
  for (const id of ids) {
    const file = fileOf(idOf[id]);
    if (!file) continue;
    if (platform === 'ios') rmSync(file, { force: true });
    else {
      const text = readFileSync(file, 'utf8');
      if (!text.includes('#if !OpenSwiftUI')) writeFileSync(file, text.replace(/^(struct [\s\S]*)$/m, '#if !OpenSwiftUI\n$1#endif\n'));
    }
  }
  excluded[platform] = [...new Set([...excluded[platform], ...ids])].sort();
  writeFileSync(excludedPath, JSON.stringify(excluded, null, 1) + '\n');
  console.error(`prune ${platform}: round ${round}, ${ids.length} cases excluded (${excluded[platform].length} in all)`);
  for (const id of ids) console.error(`  ${id}: ${output.match(new RegExp(`(?:Generated|Agreement)/${idOf[id]}\\.swift:\\d+:\\d+: error: (.*)`))?.[1] ?? ''}`);
  const catalog = spawnSync('node', [join(here, 'generate.mjs'), 'catalog'], { stdio: 'inherit' });
  if (catalog.status !== 0) process.exit(1);
}
console.error(`prune ${platform}: still failing after 8 rounds`);
process.exit(1);
