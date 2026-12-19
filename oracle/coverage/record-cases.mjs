#!/usr/bin/env node
// Record every generated API case (generate.mjs) against a running renderer (oracle role):
//
//   node record-cases.mjs [port] [--from <case>] [--restart <command>]   port: MOTU_RENDERER_PORT, else 8787
//
// Mounts ApiCases.ApiCase once per case, by name, straight over the renderer protocol (no browser:
// over a thousand cases at a page each would take an hour), waits for each settled frame, unmounts.
// The renderer records each answer (MOTU_RECORD), keyed by target and seed as a page's would be, so
// compare.mjs pairs them with the other side's. Cases the platform excluded are skipped.
// Then the ENVIRONMENT MATRIX (../environments.json): one case in five again under each environment's
// settings (the seed's `_environment`), each answer keyed by them; MOTU_ENVIRONMENTS=0 leaves it out.
// Then the KNOB MATRIX (../knobs.json): the device probe under each of its knob settings (the seed's
// `_device`); MOTU_KNOBS=0 leaves it out. On a Mac a granted permission is set on the Simulator first.
// Exits 0 once every case was asked (a case that errors is reported, not fatal), 2 if it cannot connect,
// 3 if the renderer stopped answering (it crashed or hung): the case it was showing is printed last,
// as `stopped at <case>`, and --from the case after it resumes. With --restart, the command (a shell
// line that starts the renderer again, in the background) is run instead, and the cases go on after
// the one that stopped it: each such case is printed as `stopped by <case>`, a case to exclude.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const module = join(here, '../../examples/ios-samples/ApiCases');
const argv = process.argv.slice(2);
const option = (flag) => (argv.indexOf(flag) >= 0 ? argv[argv.indexOf(flag) + 1] : null);
const flagged = new Set(['--from', '--restart'].map((f) => argv.indexOf(f) + 1).filter((k) => k > 0));
const from = option('--from');
const restart = option('--restart');
const port = Number(argv.find((a, k) => /^\d+$/.test(a) && !flagged.has(k)) ?? process.env.MOTU_RENDERER_PORT ?? 8787);
const cases = Object.keys(JSON.parse(readFileSync(join(module, 'cases.json'), 'utf8')));
const excluded = existsSync(join(module, 'excluded.json')) ? JSON.parse(readFileSync(join(module, 'excluded.json'), 'utf8')).ios : [];
const all = cases.filter((c) => !excluded.includes(c));
// MOTU_ONLY (the local loop's --only): only the cases whose name it matches (a regular expression, any case).
const only = process.env.MOTU_ONLY ? new RegExp(process.env.MOTU_ONLY, 'i') : null;
// Each run: a case, under the device's settings or an environment's (`label` names both).
const matrix = process.env.MOTU_ENVIRONMENTS === '0' ? {} : JSON.parse(readFileSync(join(here, '../environments.json'), 'utf8')).environments;
const sampled = all.filter((c) => !c.startsWith('Agreement.') && createHash('sha256').update(c).digest()[1] % 5 === 0);
const knobs = process.env.MOTU_KNOBS === '0' ? { knobs: {} } : JSON.parse(readFileSync(join(here, '../knobs.json'), 'utf8'));
const runs = [
  ...all.map((name) => ({ label: name, seed: { name } })),
  ...Object.entries(matrix).flatMap(([env, settings]) => sampled.map((name) => ({ label: `${name} @${env}`, seed: { name, _environment: settings } }))),
  ...Object.entries(knobs.knobs).map(([name, set]) => ({ label: `${knobs.probe} @${name}`, target: knobs.probe, seed: { _device: set } })),
];
const names = (from ? runs.slice(Math.max(0, runs.findIndex((r) => r.label === from))) : runs).filter((r) => !only || only.test(r.label));

/** A connection to the renderer: request() answers each message, or {type: 'closed'} once it is gone. */
function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.binaryType = 'arraybuffer';
    const waiting = new Map();
    let seq = 0, closed = false;
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const msg = JSON.parse(event.data);
      const done = waiting.get(msg.seq);
      if (done && msg.type !== 'progress') { waiting.delete(msg.seq); done(msg); }
    };
    ws.onclose = () => { closed = true; for (const done of waiting.values()) done({ type: 'closed' }); waiting.clear(); };
    ws.onerror = () => reject(new Error(`no renderer on port ${port}`));
    ws.onopen = () => resolve({
      request: (msg, ms = 60_000) => new Promise((done) => {
        if (closed) return done({ type: 'closed' });
        const n = ++seq;
        const timer = setTimeout(() => { waiting.delete(n); done({ type: 'error', message: `no answer in ${ms / 1000} s` }); }, ms);
        waiting.set(n, (m) => { clearTimeout(timer); done(m); });
        ws.send(JSON.stringify({ ...msg, seq: n }));
      }),
      close: () => ws.close(),
    });
  });
}

/** Connect, trying for up to `ms` (a renderer starting again builds and boots first). */
async function connectWithin(ms) {
  const until = Date.now() + ms;
  for (;;) {
    try { return await connect(); } catch (e) { if (Date.now() > until) throw e; }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

let renderer = await connect().catch((e) => { console.error(`record-cases: ${e.message}`); process.exit(2); });
await renderer.request({ type: 'display', reset: true });
let failed = 0;
const stoppedBy = [];
const started = Date.now();
// A permission knob, on the Simulator: the device's privacy setting, which only the host can set
// (`xcrun simctl privacy`), set before the mount; the renderer then reads the device's answer and counts
// the knob applied only if it is the one asked (swift/Sources/MotuRenderer/DevicePermissions.swift).
// Granting only: a revoke or reset ends the app. A grant stays for the runs after it, so the knob matrix
// puts it last (../knobs.json). The permissions simctl has: Android's names, simctl's services.
const simctlServices = { microphone: 'microphone', location: 'location', photos: 'photos', contacts: 'contacts', calendar: 'calendar', reminders: 'reminders', motion: 'motion' };
const bundle = process.env.MOTU_IOS_BUNDLE ?? 'dev.motu.lagoon.samples';
async function grantPermissions(seed) {
  if (process.platform !== 'darwin') return;
  for (const [name, state] of Object.entries(seed?._device?.permissions ?? {})) {
    if (state !== 'granted' || !simctlServices[name]) continue;
    const r = spawnSync('xcrun', ['simctl', 'privacy', 'booted', 'grant', simctlServices[name], bundle], { encoding: 'utf8' });
    console.log(`simctl privacy grant ${simctlServices[name]}: ${r.status === 0 ? 'done' : `failed (${(r.stderr || '').trim()})`}`);
  }
  // A Simulator that ended the app for it: started again, not a case that stopped it.
  if ((await renderer.request({ type: 'display', reset: true })).type === 'closed' && restart) {
    console.log('the app ended on the privacy change: starting the renderer again');
    renderer.close();
    spawnSync('bash', ['-c', restart], { stdio: 'inherit' });
    renderer = await connectWithin(15 * 60_000).catch((e) => { console.error(`record-cases: ${e.message} after a restart`); process.exit(2); });
    await renderer.request({ type: 'display', reset: true });
  }
}

for (const [i, { label: name, seed, target = 'ApiCases.ApiCase' }] of names.entries()) {
  if (seed._device?.permissions) await grantPermissions(seed);
  const answer = await renderer.request({ type: 'mount', slot: 'x-api-case#cases', target, seed });
  if (answer.type === 'closed' || /no answer/.test(answer.message ?? '')) {
    if (!restart) { console.log(`stopped at ${name}`); process.exit(3); }
    console.log(`stopped by ${name}: starting the renderer again`);
    stoppedBy.push(name);
    renderer.close();
    spawnSync('bash', ['-c', restart], { stdio: 'inherit' });
    renderer = await connectWithin(15 * 60_000).catch((e) => { console.error(`record-cases: ${e.message} after a restart`); process.exit(2); });
    await renderer.request({ type: 'display', reset: true });
    continue;
  }
  if (answer.type !== 'settled') { failed++; console.log(`✗ ${name}: ${answer.message ?? answer.type}`); }
  await renderer.request({ type: 'unmount', slot: 'x-api-case#cases' });
  if ((i + 1) % 200 === 0) console.log(`${i + 1}/${names.length} cases (${Math.round((Date.now() - started) / 1000)} s)`);
}
renderer.close();
for (const name of stoppedBy) console.log(`stopped by ${name}`);
console.log(`record-cases: ${names.length - failed - stoppedBy.length}/${names.length} cases settled in ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
