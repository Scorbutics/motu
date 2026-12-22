#!/usr/bin/env node
// Measure how iOS moves views over time (oracle role), with the lab's motion probes (LabProbes/Sources/
// Motion.swift and the *MotionProbe / BackSwipeProbe / AnimationCurvesProbe views):
//
//   node run.mjs [port] <out-dir>      port: the renderer's (the hub's), else MOTU_RENDERER_PORT, else 8787
//
// Each probe is mounted with `run` straight over the renderer protocol: it moves by itself (a push and a pop,
// a sheet and an alert, the animation curves), or waits for the fingers this script sends the booted
// Simulator with idb (`idb ui swipe`: the pull past a scroll view's edge, the flings) or XCTest (the back swipe). Then
// the probe is asked again with `round` 1, and reports every line it sampled as its `onReport` event, which
// is written to <out-dir>/<probe>.txt. Outputs only: positions and public animation parameters of the
// running app. Exits 0 when every probe reported, 1 when one did not, 2 when it cannot connect.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const port = Number(argv.find((a) => /^\d+$/.test(a)) ?? process.env.MOTU_RENDERER_PORT ?? 8787);
const out = argv.find((a) => !/^\d+$/.test(a));
if (!out) { console.error('usage: run.mjs [port] <out-dir>'); process.exit(2); }
mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The booted Simulator's id, for idb. */
function booted() {
  const r = spawnSync('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'], { encoding: 'utf8' });
  const devices = Object.values(JSON.parse(r.stdout || '{}').devices ?? {}).flat();
  return devices.find((d) => d.state === 'Booted')?.udid;
}

/** A finger from (x1, y1) to (x2, y2) over `duration` seconds (screen points), on the booted Simulator, in
 *  steps of `delta` points. idb spends about as long on each step whatever the duration asked (capture
 *  50748798611: 300 points in 5-point steps took 0.4 to 8 s), so a fling is made of few, long steps. */
function swipe(udid, [x1, y1, x2, y2], duration, delta = 5) {
  const r = spawnSync('idb', ['ui', 'swipe', '--udid', udid, '--duration', String(duration), '--delta', String(delta),
    String(x1), String(y1), String(x2), String(y2)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`idb ui swipe failed: ${(r.stderr || r.stdout || r.error?.message || '').trim()}`);
}

/** A finger from the leading edge, with XCTest (oracle/motion/edge, built for testing by the oracle job:
 *  MOTU_EDGE_XCTESTRUN names its .xctestrun). idb's touches reach UIKit's pop gesture and it fails them at once
 *  (captures 50836690256, 50879039715). Returns when the finger has lifted. */
function edgeSwipe(udid, { y, swipes }) {
  const xctestrun = process.env.MOTU_EDGE_XCTESTRUN;
  if (!xctestrun) throw new Error('no MOTU_EDGE_XCTESTRUN: the edge swipe was not built');
  const r = spawnSync('xcodebuild', ['test-without-building', '-xctestrun', xctestrun,
    '-destination', `platform=iOS Simulator,id=${udid}`, '-only-testing:EdgeSwipe/EdgeSwipeTests/testBackSwipe'], {
    encoding: 'utf8', timeout: 600_000,
    env: { ...process.env, TEST_RUNNER_MOTU_SWIPE_Y: String(y), TEST_RUNNER_MOTU_SWIPES: swipes.map(([to, speed]) => `${to}:${speed}`).join(';') },
  });
  const said = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  console.log(said.split('\n').filter((l) => /MOTU_EDGE_SWIPE|error|failed|passed/i.test(l)).slice(0, 20).join('\n'));
  if (r.status !== 0) throw new Error(`the edge swipe failed (xcodebuild ${r.status ?? r.error?.message})`);
}

/** The renderer: request() answers each message with its events, or {type: 'closed'}. */
function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const waiting = new Map();
    let seq = 0;
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const msg = JSON.parse(event.data);
      const w = waiting.get(msg.seq);
      if (!w) return;
      if (msg.type === 'event') { w.events.push(msg); return; }
      if (msg.type === 'progress') return;
      waiting.delete(msg.seq);
      clearTimeout(w.timer);
      w.done({ ...msg, events: w.events });
    };
    ws.onclose = () => { for (const w of waiting.values()) w.done({ type: 'closed', events: w.events }); waiting.clear(); };
    ws.onerror = () => reject(new Error(`cannot connect to ws://127.0.0.1:${port}`));
    ws.onopen = () => resolve({
      request(msg, ms = 60_000) {
        const n = ++seq;
        return new Promise((done) => {
          const timer = setTimeout(() => { waiting.delete(n); done({ type: 'error', message: `no answer in ${ms / 1000} s`, events: [] }); }, ms);
          waiting.set(n, { done, timer, events: [] });
          ws.send(JSON.stringify({ ...msg, seq: n }));
        });
      },
      close: () => ws.close(),
    });
  });
}

// What each probe needs: how long it moves by itself, and the fingers (from, to, seconds; then the wait
// for the motion they start to end). Screen points on the iPhone the oracle boots (393 × 852 or larger):
// a probe fills the screen.
const everyProbe = [
  { target: 'LabProbes.NavigationMotionProbe', wait: 3200 },
  { target: 'LabProbes.AnimationCurvesProbe', wait: 3300 },
  // A sheet, an alert, a full-screen cover, a confirmation dialog and a popover, each in and out, and each at
  // rest as a tree.
  { target: 'LabProbes.SheetMotionProbe', wait: 12600 },
  {
    target: 'LabProbes.ScrollMotionProbe', wait: 1000, swipes: [
      // Inside the probe's 600-point scroll view, at the window's top.
      { from: [196, 150, 196, 450], duration: 1.0, then: 3500 }, // a slow pull past the top edge
      { from: [196, 500, 196, 200], duration: 0.3, delta: 20, then: 4500 }, // flings, ever faster
      { from: [196, 500, 196, 200], duration: 0.15, delta: 50, then: 5000 },
      { from: [196, 500, 196, 200], duration: 0.08, delta: 100, then: 5500 },
    ],
  },
  {
    target: 'LabProbes.BackSwipeProbe', wait: 2000, swipes: [
      // From the leading edge, past the middle, inside the probe's 700 points, with XCTest (edgeSwipe): idb's
      // touches, at x=2 and at x=0, were failed by the pop gesture at once.
      // One XCTest run, the probe pushing again a second after each pop: lifted before the middle slowly
      // (it goes back), past it; then where a slow finger's lift starts to pop (0.42 to 0.60 of the width),
      // and how fast a short flick (0.2 of the width) must be to pop.
      { edge: { y: 420, swipes: [[120, 200], [330, 800],
        [169, 150], [189, 150], [205, 150], [221, 150], [241, 150],
        [80, 300], [80, 600], [80, 1000], [80, 1500], [80, 2500]] }, then: 3000 },
    ],
  },
];

// MOTU_MOTION_PROBES: only these (their names, comma-separated), as on the iPad, which has no back swipe
// worth its own capture.
const only = (process.env.MOTU_MOTION_PROBES ?? '').split(',').map((p) => p.trim()).filter(Boolean);
const probes = only.length ? everyProbe.filter((p) => only.includes(p.target.split('.').pop())) : everyProbe;

let renderer;
try {
  renderer = await connect();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const udid = booted();
console.log(`renderer on ${port}; Simulator ${udid ?? 'none booted'}`);
await renderer.request({ type: 'display', reset: true });
let failed = 0;
for (const probe of probes) {
  const name = probe.target.split('.').pop();
  const slot = 'x-motion#m';
  const lines = [];
  try {
    const mounted = await renderer.request({ type: 'mount', slot, target: probe.target, seed: { run: true, round: 0 } });
    if (mounted.type !== 'settled') throw new Error(`mount: ${mounted.message ?? mounted.type}`);
    await sleep(probe.wait);
    for (const s of probe.swipes ?? []) {
      if (!udid) throw new Error('no booted Simulator to swipe on');
      if (s.edge) edgeSwipe(udid, s.edge);
      else swipe(udid, s.from, s.duration, s.delta);
      await sleep(s.then);
    }
    const asked = await renderer.request({ type: 'keys', slot, values: { run: true, round: 1 } });
    if (asked.type !== 'settled') throw new Error(`keys: ${asked.message ?? asked.type}`);
    const report = asked.events.find((e) => e.name === 'onReport');
    if (!report) throw new Error('the probe did not report');
    lines.push(String(report.detail?.[0] ?? ''));
  } catch (e) {
    failed++;
    lines.push(`# failed: ${e.message}`);
    console.log(`${name}: ${e.message}`);
  }
  await renderer.request({ type: 'unmount', slot });
  writeFileSync(join(out, `${name}.txt`), lines.join('\n') + '\n');
  console.log(`${name}: ${lines.join('\n').split('\n').length} line(s)`);
  // In the job's log too, readable before the run's artifacts are.
  console.log(`::group::${name}`);
  console.log(lines.join('\n'));
  console.log('::endgroup::');
}
renderer.close();
process.exit(failed ? 1 : 0);
