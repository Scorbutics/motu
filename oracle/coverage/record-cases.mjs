#!/usr/bin/env node
// Record every generated API case (generate.mjs) against a running renderer (oracle role):
//
//   node record-cases.mjs [port] [--from <case>]     port: MOTU_RENDERER_PORT, else 8787
//
// Mounts ApiCases.ApiCase once per case, by name, straight over the renderer protocol (no browser:
// over a thousand cases at a page each would take an hour), waits for each settled frame, unmounts.
// The renderer records each answer (MOTU_RECORD), keyed by target and seed as a page's would be, so
// compare.mjs pairs them with the other side's. Cases the platform excluded are skipped.
// Exits 0 once every case was asked (a case that errors is reported, not fatal), 2 if it cannot connect,
// 3 if the renderer stopped answering (it crashed or hung): the case it was showing is printed last,
// as `stopped at <case>`, and --from the case after it resumes.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const module = join(here, '../../examples/ios-samples/ApiCases');
const argv = process.argv.slice(2);
const fromAt = argv.indexOf('--from');
const from = fromAt >= 0 ? argv[fromAt + 1] : null;
const port = Number(argv.find((a, i) => /^\d+$/.test(a) && (fromAt < 0 || i !== fromAt + 1)) ?? process.env.MOTU_RENDERER_PORT ?? 8787);
const cases = Object.keys(JSON.parse(readFileSync(join(module, 'cases.json'), 'utf8')));
const excluded = existsSync(join(module, 'excluded.json')) ? JSON.parse(readFileSync(join(module, 'excluded.json'), 'utf8')).ios : [];
const all = cases.filter((c) => !excluded.includes(c));
const names = from ? all.slice(Math.max(0, all.indexOf(from))) : all;

const ws = new WebSocket(`ws://127.0.0.1:${port}`);
ws.binaryType = 'arraybuffer';
const waiting = new Map();
ws.onmessage = (event) => {
  if (typeof event.data !== 'string') return;
  const msg = JSON.parse(event.data);
  const done = waiting.get(msg.seq);
  if (done && msg.type !== 'progress') { waiting.delete(msg.seq); done(msg); }
};
let closed = false;
ws.onclose = () => { closed = true; for (const done of waiting.values()) done({ type: 'closed' }); waiting.clear(); };
await new Promise((open, fail) => { ws.onopen = open; ws.onerror = () => fail(new Error(`no renderer on port ${port}`)); })
  .catch((e) => { console.error(`record-cases: ${e.message}`); process.exit(2); });

let seq = 0;
const request = (msg, ms = 60_000) => new Promise((done) => {
  const n = ++seq;
  const timer = setTimeout(() => { waiting.delete(n); done({ type: 'error', message: `no answer in ${ms / 1000} s` }); }, ms);
  waiting.set(n, (m) => { clearTimeout(timer); done(m); });
  ws.send(JSON.stringify({ ...msg, seq: n }));
});

await request({ type: 'display', reset: true });
let failed = 0;
const started = Date.now();
for (const [i, name] of names.entries()) {
  const answer = closed ? { type: 'closed' } : await request({ type: 'mount', slot: 'x-api-case#cases', target: 'ApiCases.ApiCase', seed: { name } });
  if (answer.type === 'closed' || /no answer/.test(answer.message ?? '')) {
    console.log(`stopped at ${name}`);
    process.exit(3);
  }
  if (answer.type !== 'settled') { failed++; console.log(`✗ ${name}: ${answer.message ?? answer.type}`); }
  await request({ type: 'unmount', slot: 'x-api-case#cases' });
  if ((i + 1) % 200 === 0) console.log(`${i + 1}/${names.length} cases (${Math.round((Date.now() - started) / 1000)} s)`);
}
ws.close();
console.log(`record-cases: ${names.length - failed}/${names.length} cases settled in ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
