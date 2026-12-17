#!/usr/bin/env node
// live-bench.mjs — how smooth the Linux renderer's LIVE stream is, measured as a page receives it.
//
//   node live-bench.mjs [--port 8787] [--target TimingCurves.TimingCurves] [--tap Play] [--seconds 3]
//
// Mounts the island, turns the stream on (NRP `stream`, as the lagoon page does), acknowledges each
// frame as a page would once it has drawn it, taps the node whose text is `--tap` through the live
// finger (pointer down, then up, at its centre), and counts what arrives until the stream goes still
// or `--seconds` pass. Prints frames per second, the gaps between frames and the renderer's own cost
// per frame (the engine, the damage, the bands' drawing and encoding). Exits 0 when it measured something, 2 when it could not run.
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const port = Number(args.port ?? process.env.MOTU_RENDERER_PORT ?? 8787);
const target = args.target ?? 'TimingCurves.TimingCurves';
const tapText = args.tap ?? 'Play';
const seconds = Number(args.seconds ?? 3);
const slot = 'bench';

const fail = (why) => { console.error(`live-bench: ${why}`); process.exit(2); };
const ws = new WebSocket(`ws://127.0.0.1:${port}`);
ws.binaryType = 'arraybuffer';
let seq = 0;
const waiting = new Map();
const frames = [];
let onStill = null;
let measuring = false;

const send = (m) => new Promise((ok) => { const s = ++seq; waiting.set(s, ok); ws.send(JSON.stringify({ ...m, seq: s, slot })); });

ws.onmessage = (e) => {
  if (e.data instanceof ArrayBuffer) {
    const b = new Uint8Array(e.data);
    if (b[0] !== 0x4d || b[1] !== 0x4f || b[2] !== 0x54 || b[3] !== 0x46) return;
    const n = (b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7];
    const meta = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n)));
    if (measuring) frames.push({ at: performance.now(), bytes: b.length, meta });
    ws.send(JSON.stringify({ type: 'ack', frame: meta.frame }));
    return;
  }
  const m = JSON.parse(String(e.data));
  if (m.type === 'stream') { if (m.state === 'still') onStill?.(); return; }
  const done = waiting.get(m.seq);
  if (done) { waiting.delete(m.seq); done(m); }
};
ws.onerror = () => fail(`no renderer on 127.0.0.1:${port}`);

const still = (ms) => new Promise((ok) => { const t = setTimeout(() => { onStill = null; ok(false); }, ms); onStill = () => { clearTimeout(t); onStill = null; ok(true); }; });

ws.onopen = async () => {
  const mounted = await send({ type: 'mount', target, seed: {} });
  if (mounted.type !== 'settled') fail(`mount: ${mounted.message ?? JSON.stringify(mounted).slice(0, 200)}`);
  const node = mounted.semantics.nodes.find((n) => n.text === tapText) ?? mounted.semantics.nodes.find((n) => n.text.includes(tapText));
  if (!node) fail(`nothing reads '${tapText}': ${mounted.semantics.nodes.map((n) => n.text).join(' | ')}`);
  const on = await send({ type: 'stream', on: true, window: Number(args.window ?? 4) });
  if (!on.stream) fail(`stream refused: ${on.message ?? JSON.stringify(on)}`);
  await still(5000);
  const [x, y, w, h] = node.bounds;
  const at = { x: x + w / 2, y: y + h / 2 };
  measuring = true;
  const t0 = performance.now();
  await send({ type: 'input', action: 'pointer', phase: 'down', ...at, t: 0 });
  const tUp = performance.now();
  await send({ type: 'input', action: 'pointer', phase: 'up', ...at, t: 50 });
  const tActed = performance.now();
  const wentStill = await still(seconds * 1000);
  measuring = false;
  await send({ type: 'stream', on: false });
  ws.close();
  // A frame is what one tick sent: one message per band of the screen it changed (`tick`).
  const ticks = [];
  for (const f of frames) {
    const t = ticks.at(-1);
    if (t && f.meta.tick != null && t.meta.tick === f.meta.tick) { t.bytes += f.bytes; t.area += f.meta.w * f.meta.h; t.last = f.at; }
    else ticks.push({ at: f.at, last: f.at, bytes: f.bytes, area: f.meta.w * f.meta.h, meta: f.meta });
  }
  if (ticks.length < 2) fail(`${ticks.length} frame(s) after tapping '${node.text}'${wentStill ? ' (it went still)' : ''}`);
  const span = (ticks.at(-1).at - ticks[0].at) / 1000;
  const gaps = ticks.slice(1).map((f, i) => f.at - ticks[i].at).sort((a, b) => a - b);
  const q = (p) => gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))].toFixed(1);
  const keys = [...new Set(ticks.flatMap((f) => Object.keys(f.meta.timing ?? {})))];
  const avg = (k) => (ticks.reduce((s, f) => s + (f.meta.timing?.[k] ?? 0), 0) / ticks.length).toFixed(1);
  const kb = ticks.reduce((s, f) => s + f.bytes, 0) / ticks.length / 1024;
  const area = ticks.reduce((s, f) => s + f.area, 0) / ticks.length / (ticks[0].meta.width * ticks[0].meta.height);
  console.log(`live-bench: ${target}, tapped '${node.text}': ${ticks.length} frames in ${span.toFixed(2)} s = ${((ticks.length - 1) / span).toFixed(1)} fps${wentStill ? '' : ` (still moving after ${seconds} s)`}`);
  console.log(`  first frame ${(ticks[0].at - tUp).toFixed(0)} ms after the finger lifted (the tap answered in ${(tActed - tUp).toFixed(0)} ms, the press in ${(tUp - t0).toFixed(0)} ms); gaps p50 ${q(0.5)} p90 ${q(0.9)} p99 ${q(0.99)} max ${gaps.at(-1).toFixed(1)} ms`);
  console.log(`  renderer per frame (ms): ${keys.map((k) => `${k} ${avg(k)}`).join(', ')}`);
  console.log(`  ${kb.toFixed(1)} KiB a frame in ${(frames.length / ticks.length).toFixed(1)} messages, ${(area * 100).toFixed(1)}% of the screen redrawn on average`);
  process.exit(0);
};
