#!/usr/bin/env node
// Another device's score (oracle role): the environment matrix's iPad, by the dashboard's stage rules.
//
//   node oracle/coverage/device.mjs <device> [--oracle <capture-run>] [--local <dir>] [--json]
//
// The capture's ios-oracle-ios-samples-<device> (the iPad job of ios-oracle.yml, oracle/devices.json)
// against the Linux engine's recording of the same frames drawn for that device (local.sh:
// <dir>/ios-engine-ios-samples-<device>, MOTU_DEVICE=<device>). Stages as the dashboard's: structure
// (the same text nodes, roles), layout (every matched node and the frame within 0.5 pt, at the device's
// density), pixels (0.05% outside the text band and the symbol zone). Held-out API cases are counted
// apart, in totals only. Exits 0 with the numbers, 2 when it could not compute them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const argv = process.argv.slice(2);
const valueOf = (flag) => (argv.indexOf(flag) >= 0 ? argv[argv.indexOf(flag) + 1] : null);
const fail = (why) => { console.error(`device: ${why}`); process.exit(2); };
const device = argv.find((a, i) => !a.startsWith('--') && !['--oracle', '--local'].includes(argv[i - 1]));
if (!device) fail('usage: device.mjs <device> [--oracle <capture-run>] [--local <dir>] [--json]');
const capture = valueOf('--oracle') ?? String(JSON.parse(readFileSync(join(root, 'oracle/bundle.json'), 'utf8')).run);
const runs = join(here, '.runs');
const oracle = join(runs, capture, `ios-oracle-ios-samples-${device}`, 'ios-lab-recording.jsonl');
const linux = join(valueOf('--local') ?? join(runs, 'local'), `ios-engine-ios-samples-${device}`, 'linux-recording.jsonl');
for (const p of [oracle, linux]) if (!existsSync(p)) fail(`no recording at ${p}`);

const out = JSON.parse(execFileSync('node', [join(root, 'swift/linux-renderer/compare.mjs'), oracle, linux, '--json'], { maxBuffer: 1 << 28 }).toString());
const heldOut = new Set(JSON.parse(readFileSync(join(root, 'examples/ios-samples/ApiCases/heldout.json'), 'utf8')));
const apiCase = (key) => { const m = String(key).match(/^ApiCases\.ApiCase (\{.*\})$/); try { return m ? JSON.parse(m[1]).name : null; } catch { return null; } };
const profile = JSON.parse(readFileSync(join(root, 'oracle/devices.json'), 'utf8')).devices[device] ?? fail(`no device ${device} in oracle/devices.json`);
const density = profile.density ?? fail(`${device}: density is not measured yet (oracle/devices.json)`);
const layoutPx = 0.5 * density;
const cases = [
  ...out.frames.map((f) => {
    const s2 = f.missing.length === 0 && f.extra.length === 0 && f.roles === 0;
    const s3 = s2 && f.maxBoundsPx <= layoutPx && f.dHeight <= layoutPx && f.dWidth <= layoutPx;
    const s4 = s3 && f.pixelsOutsideText != null && f.pixelsOutsideText <= 0.05;
    return { key: f.key, stages: [true, s2, s3, s4] };
  }),
  ...out.oracleOnly.map((key) => ({ key, stages: [false, false, false, false] })),
].filter((c) => !String(apiCase(c.key) ?? '').startsWith('Agreement.'));
const held = (c) => heldOut.has(apiCase(c.key));
const tally = (cs) => [0, 1, 2, 3].map((k) => cs.filter((c) => c.stages[k]).length);
const result = {
  device, capture,
  frames: cases.filter((c) => !held(c)).length, stages: tally(cases.filter((c) => !held(c))),
  heldOut: { frames: cases.filter(held).length, stages: tally(cases.filter(held)) },
  failing: cases.filter((c) => !held(c) && !c.stages[2]).map((c) => c.key),
};
if (argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  const line = (n, s) => ['renders', 'structure', 'layout', 'pixels'].map((name, k) => `${k + 1} ${name} ${s[k]}/${n}`).join(' · ');
  console.log(`${device} (capture ${capture}): ${line(result.frames, result.stages)}`);
  console.log(`  held out: ${line(result.heldOut.frames, result.heldOut.stages)}`);
}
