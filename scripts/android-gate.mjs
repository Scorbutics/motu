#!/usr/bin/env node
// The Android lagoon POC's GATE (docs/proposals/android-lagoon-poc.md, step 2), driven from text only.
//
//   node scripts/android-gate.mjs            spawn the renderer, run the gate, shut it down
//   node scripts/android-gate.mjs --attach   use a renderer already listening on MOTU_RENDERER_PORT
//
// Exit codes are motu's: 0 the gate holds · 1 contradicted (a check failed) · 2 could not run.
// Frames and semantics dumps are written to examples/android-hello/motu/android/build/gate/.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'examples/android-hello');
const OUT = join(APP, 'motu/android/build/gate');
const PORT = Number(process.env.MOTU_RENDERER_PORT ?? 8787);
const ATTACH = process.argv.includes('--attach');
const FILTER = 'dev.example.hello.MemberFilterKt.MemberFilter';
const SUMMARY = 'dev.example.hello.GroupSummaryKt.GroupSummary';
// The app's own sample group (what a first launch shows): data classes Member and Expense, as JSON.
const SAMPLE = JSON.parse(readFileSync(join(APP, 'app/src/main/res/raw/sample_group.json'), 'utf8'));
const GROUP = { groupName: SAMPLE.name, members: SAMPLE.members, expenses: SAMPLE.expenses };

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const couldNotRun = (why) => {
  console.error(`could not run: ${why}`);
  process.exit(2);
};
// Never leave a renderer behind: ask it to stop, then kill the Gradle client (the build is cancelled with it).
process.on('exit', () => {
  try { if (!ATTACH && ws?.readyState === 1) ws.send(JSON.stringify({ type: 'shutdown' })); } catch {}
  child?.kill();
});

// ---------------------------------------------------------------- renderer process
let child;
let coldMs;
async function startRenderer() {
  const t0 = Date.now();
  child = spawn(join(APP, 'motu/android/run-renderer.sh'), [], {
    env: { ...process.env, MOTU_RENDERER_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no MOTU_RENDERER_READY within 10 minutes')), 600_000);
    const onData = (buf) => {
      log += buf;
      if (log.includes('MOTU_RENDERER_READY')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`renderer exited (${code}) before READY:\n${log.split('\n').slice(-40).join('\n')}`));
    });
  }).catch((e) => couldNotRun(e.message));
  coldMs = Date.now() - t0;
  child.removeAllListeners('exit');
}

// ---------------------------------------------------------------- protocol client
let ws;
let seq = 0;
const inbox = [];
let wake;
function connect() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`cannot connect to ws://127.0.0.1:${PORT}`));
    ws.onmessage = (e) => {
      inbox.push(JSON.parse(e.data));
      wake?.();
    };
  });
}
async function next(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (!inbox.length) {
    if (Date.now() > deadline) throw new Error('no reply within timeout');
    await new Promise((r) => {
      wake = r;
      setTimeout(r, 50);
    });
  }
  return inbox.shift();
}
/** Send one request; collect events until its ONE terminal reply (settled | error | ready). */
async function request(msg) {
  const s = ++seq;
  const t0 = performance.now();
  ws.send(JSON.stringify({ seq: s, ...msg }));
  const events = [];
  for (;;) {
    const m = await next();
    if (m.type === 'event') events.push(m);
    else return { ...m, events, rtt: performance.now() - t0 };
  }
}
/** Nothing else may arrive after the terminal reply: the one-settled rule. */
async function strays(ms = 500) {
  await new Promise((r) => setTimeout(r, ms));
  return inbox.splice(0);
}
function save(name, settled) {
  if (settled.png) writeFileSync(join(OUT, `${name}.png`), Buffer.from(settled.png, 'base64'));
  if (settled.semantics) writeFileSync(join(OUT, `${name}.semantics.txt`), settled.semantics.text + '\n');
}
const textOf = (r) => r.semantics?.text ?? `<${r.type}: ${r.message ?? ''}>`;

// ---------------------------------------------------------------- the gate
mkdirSync(OUT, { recursive: true });
if (!ATTACH) await startRenderer();
await connect().catch((e) => couldNotRun(e.message));

try {
  const ready = await request({ type: 'hello', v: 0 });
  if (ready.type !== 'ready') couldNotRun(`hello answered with ${JSON.stringify(ready)}`);
  console.log(`renderer: ${ready.platform} · ${ready.renderer} · sdk ${ready.sdk}${coldMs ? ` · cold start ${(coldMs / 1000).toFixed(1)} s` : ''}\n`);

  // 1. Text from a seed — data classes (Member, Expense) built from JSON by their constructors.
  const f0 = await request({ type: 'mount', slot: 'filter', target: FILTER, seed: { members: SAMPLE.members } });
  save('filter-everyone', f0);
  check('1a MemberFilter{members} renders a chip per member', f0.type === 'settled' && /"Chloé"/.test(textOf(f0)), JSON.stringify(textOf(f0)));
  const s3 = await request({ type: 'mount', slot: 'summary', target: SUMMARY, seed: GROUP });
  save('summary-sample', s3);
  check('1b GroupSummary{sample group} renders "4 people · €611.55 spent"', s3.type === 'settled' && /4 people · €611\.55 spent/.test(textOf(s3)), JSON.stringify(textOf(s3)));

  // 2. Determinism: the same seed twice — first in the same slot, then in a FRESH slot.
  const s3b = await request({ type: 'mount', slot: 'summary', target: SUMMARY, seed: GROUP });
  const s3c = await request({ type: 'mount', slot: 'summary-again', target: SUMMARY, seed: GROUP });
  await request({ type: 'unmount', slot: 'summary-again' });
  const samePng = s3.pngSha256 === s3b.pngSha256 && s3b.pngSha256 === s3c.pngSha256;
  const sameText = textOf(s3) === textOf(s3b) && textOf(s3b) === textOf(s3c);
  check('2  same seed → identical PNG and semantics (remount + fresh slot)', samePng && sameText,
    `png ${[s3, s3b, s3c].map((r) => r.pngSha256?.slice(0, 12)).join(' / ')}`);

  // 3. The check can fail: a changed seed must change the dump.
  const s4 = await request({ type: 'mount', slot: 'summary', target: SUMMARY, seed: { ...GROUP, me: 'ana' } });
  save('summary-as-ana', s4);
  check('3  changed seed → different PNG and semantics', s4.pngSha256 !== s3.pngSha256 && textOf(s4) !== textOf(s3),
    JSON.stringify(textOf(s4)));

  // 4. A tap reaches the island's lambda as an output event, then exactly one settled.
  const tap = await request({ type: 'input', slot: 'filter', action: 'tap', text: 'Ben' });
  save('filter-after-tap', tap);
  const stray = await strays();
  const ev = tap.events[0];
  check('4  tap "Ben" → event onSelect ["ben"], then exactly one settled',
    tap.type === 'settled' && tap.events.length === 1 && ev?.name === 'onSelect' &&
      JSON.stringify(ev.detail) === '["ben"]' && stray.length === 0,
    `events ${JSON.stringify(tap.events.map((e) => [e.name, e.detail]))}, terminal ${tap.type}, strays ${stray.length}`);

  // A refusal is an error, never a hang: a seed whose shape is not the data class's.
  const bad = await request({ type: 'mount', slot: 'bad', target: SUMMARY, seed: { members: [{ id: 'a', nickname: 'A' }] } });
  check('-  a seed with a field the data class lacks → error code 1', bad.type === 'error' && bad.code === 1, bad.message);

  // 5. Timings: warm re-mount (median of 10 alternating seeds).
  const rtts = [];
  for (let i = 0; i < 10; i++) rtts.push((await request({ type: 'mount', slot: 'summary', target: SUMMARY, seed: { ...GROUP, me: SAMPLE.members[i % 4].id } })).rtt);
  rtts.sort((a, b) => a - b);
  const median = rtts[5];
  check('5  warm re-mount under 1 s (median of 10)', median < 1000,
    `median ${median.toFixed(0)} ms, max ${rtts[9].toFixed(0)} ms, renderer-side ${s4.ms} ms${coldMs ? `; cold start ${(coldMs / 1000).toFixed(1)} s` : ''}`);
  writeFileSync(join(OUT, 'timings.json'), JSON.stringify({ coldStartMs: coldMs ?? null, warmRemountMs: rtts }, null, 2));
} catch (e) {
  couldNotRun(e.message);
} finally {
  if (!ATTACH) {
    ws.send(JSON.stringify({ type: 'shutdown' }));
    await new Promise((r) => setTimeout(r, 1500));
    child?.kill();
  }
  ws.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length ? `GATE CONTRADICTED: ${failed.length} of ${results.length} checks failed` : `GATE HOLDS: ${results.length} checks passed`}`);
console.log(`frames and semantics: ${OUT}`);
process.exit(failed.length ? 1 : 0);
