// What a frame of each app costs in Chrome, and where: node profile.mjs [--out <dir>] [--only <text>] [--port 8921]
// against `node packages/ios-wasm/stage.mjs --serve examples/ios-apps/motu/.web`. Each scenario runs twice:
// once timed (engine and painter apart), once under the CPU profiler of both workers, whose sampling slows
// the frames it explains. PLAYWRIGHT: playwright's index.js; SWIFT_DEMANGLE: the toolchain's swift-demangle.
//
// On a phone: `adb forward tcp:9222 localabstract:chrome_devtools_remote`, `adb reverse tcp:8921 tcp:8921`,
// Chrome in front, then --cdp http://127.0.0.1:9222. The finger is then sent straight to the app, at the same
// places of its screen whatever the page's size.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const port = arg('port', '8921'), out = arg('out', null), only = arg('only', '');
const drag = async (p, x0, y0, x1, y1, n) => { await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= n; i++) { await p.mouse.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); await p.waitForTimeout(12); } await p.mouse.up(); };
const SCENARIOS = {
  'wiggles-scroll': ['Wiggles.Wiggles_iOSApp', async (p) => { for (let k = 0; k < 3; k++) { await drag(p, 230, 700, 230, 200, 25); await p.waitForTimeout(500); await drag(p, 230, 200, 230, 700, 25); await p.waitForTimeout(500); } }],
  'wiggles-push': ['Wiggles.Wiggles_iOSApp', async (p) => { for (const y of [300, 440, 300]) { await p.mouse.click(230, y); await p.waitForTimeout(1000); await p.mouse.click(71, 79); await p.waitForTimeout(1000); } }],
  '2048-swipes': ['Game2048.Game', async (p) => { for (let k = 0; k < 10; k++) { const [dx, dy] = [[150, 0], [0, 150], [-150, 0], [0, -150]][k % 4]; await drag(p, 230, 480, 230 + dx, 480 + dy, 6); await p.waitForTimeout(350); } }],
  'curves-play': ['TimingCurves.TimingCurves', async (p) => { for (let k = 0; k < 2; k++) { await drag(p, 270, 727, 215, 727, 5); await p.mouse.click(95, 727); await p.waitForTimeout(2200); } }],
};
const q = (a, f) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : NaN);
const r1 = (x) => Math.round(x * 10) / 10;
const cdp = arg('cdp', null);
const browser = cdp ? await chromium.connectOverCDP(cdp) : await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist', ...(process.env.CHROME_ARGS ?? '').split(' ').filter(Boolean)] });
const open = async (app) => {
  const p = cdp ? await browser.contexts()[0].newPage() : await browser.newPage({ viewport: { width: 460, height: 960 } });
  await p.goto(`http://127.0.0.1:${port}/?app=${app}`);
  await p.waitForFunction(() => window.motuIos?.launched, null, { timeout: 90000 });
  await p.waitForTimeout(1200);
  if (cdp) {
    // The app's screen is at (29, 16) of the laptop's window, which the scenarios' places are from; 3 pixels a point.
    let at = [0, 0];
    const send = (phase) => p.evaluate(([phase, x, y]) => void window.motuIos.send({ type: 'app', action: 'pointer', phase, id: 0, x, y }), [phase, Math.round((at[0] - 29) * 3), Math.round((at[1] - 16) * 3)]);
    let down = false;
    const mouse = { move: async (x, y) => { at = [x, y]; if (down) await send('move'); }, down: () => { down = true; return send('down'); }, up: () => { down = false; return send('up'); },
      click: async (x, y) => { at = [x, y]; await mouse.down(); await p.waitForTimeout(60); await mouse.up(); } };
    Object.defineProperty(p, 'mouse', { value: mouse });
  }
  return p;
};
/** The workers' profilers, through the page's session. */
async function attach(page) {
  const s = await page.context().newCDPSession(page), workers = new Map(), waiting = new Map();
  let id = 0;
  s.on('Target.attachedToTarget', (e) => workers.set(e.targetInfo.url.includes('engine') ? 'engine' : 'paint', e.sessionId));
  s.on('Target.receivedMessageFromTarget', (e) => { const m = JSON.parse(e.message); waiting.get(m.id)?.(m.result); });
  await s.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false });
  const call = (w, method, params = {}) => new Promise((ok) => { waiting.set(++id, ok); void s.send('Target.sendMessageToTarget', { sessionId: workers.get(w), message: JSON.stringify({ id, method, params }) }); });
  return { workers, call };
}
const demangle = (names) => {
  if (!process.env.SWIFT_DEMANGLE) return (n) => n;
  const list = [...new Set(names)], text = execFileSync(process.env.SWIFT_DEMANGLE, ['--simplified', '--compact'], { input: list.join('\n'), maxBuffer: 1 << 28 }).toString().split('\n');
  const map = new Map(list.map((n, i) => [n, text[i]]));
  return (n) => map.get(n) ?? n;
};
function digest({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) for (const c of n.children ?? []) byId.get(c).parent = n;
  const name = demangle(nodes.map((n) => n.callFrame.functionName || '(anonymous)'));
  const label = (n) => name(n.callFrame.functionName || '(anonymous)').replace(/^motu-lagoon-wasm\.wasm\./, '');
  for (const n of nodes) { n.label = label(n); n.idle = n.label === '(idle)' || n.label === '(program)' || n.label === '(root)'; }
  const sum = (from, to) => {
    const self = new Map(), all = new Map(); let busy = 0;
    for (let i = from; i < to; i++) {
      const n = byId.get(samples[i]), ms = (timeDeltas[i + 1] ?? 0) / 1000;
      if (n.idle) continue;
      busy += ms; self.set(n.label, (self.get(n.label) ?? 0) + ms);
      const seen = new Set(); for (let x = n; x; x = x.parent) if (!x.idle && !seen.has(x.label)) { seen.add(x.label); all.set(x.label, (all.get(x.label) ?? 0) + ms); }
    }
    const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([f, ms]) => ({ ms: r1(ms), share: r1((100 * ms) / busy), f: f.slice(0, 220) }));
    return { busy: r1(busy), self: top(self, 40), inclusive: top(all, 150) };
  };
  // A run of samples without an idle one is one request: the longest are the frames that drop.
  const bursts = []; let from = -1, t = 0;
  for (let i = 0; i <= samples.length; i++) {
    const idle = i === samples.length || byId.get(samples[i]).idle;
    if (!idle && from < 0) { from = i; t = 0; }
    if (!idle) t += (timeDeltas[i + 1] ?? 0) / 1000;
    if (idle && from >= 0) { bursts.push([t, from, i]); from = -1; }
  }
  bursts.sort((a, b) => b[0] - a[0]);
  return { whole: sum(0, samples.length), slowest: bursts.slice(0, 3).map(([ms, a, b]) => ({ ms: r1(ms), ...sum(a, b) })) };
}
const rows = [];
for (const [name, [app, act]] of Object.entries(SCENARIOS)) {
  if (!name.includes(only)) continue;
  let p = await open(app);
  const from = await p.evaluate(() => window.motuIos.frames.length);
  await act(p);
  const f = (await p.evaluate(() => window.motuIos.frames)).slice(from);
  const stat = (k) => { const v = f.map((x) => x[k]).filter((x) => x != null); return { p50: r1(q(v, 0.5)), p95: r1(q(v, 0.95)), max: r1(Math.max(...v)) }; };
  const row = { scenario: name, frames: f.length, over33: f.filter((x) => x.ms > 33.3).length, over16: f.filter((x) => x.ms > 16.7).length, total: stat('ms'), engine: stat('engine'), paint: stat('paint'), kB: r1(q(f.map((x) => x.bytes ?? 0), 0.5) / 1024) };
  rows.push(row);
  console.log(JSON.stringify(row));
  console.log('  slowest:', [...f].sort((a, b) => b.ms - a.ms).slice(0, 6).map((x) => `${r1(x.ms)} (engine ${r1(x.engine)}, paint ${r1(x.paint ?? 0)})`).join(', '));
  await p.close();
  if (!out) continue;
  mkdirSync(out, { recursive: true });
  p = await open(app);
  const { call } = await attach(p);
  for (const w of ['engine', 'paint']) { await call(w, 'Profiler.enable'); await call(w, 'Profiler.setSamplingInterval', { interval: 250 }); await call(w, 'Profiler.start'); }
  await act(p);
  for (const w of ['engine', 'paint']) writeFileSync(`${out}/${name}-${w}.json`, JSON.stringify(digest((await call(w, 'Profiler.stop')).profile), null, 1));
  await p.close();
}
if (!cdp) await browser.close(); // the phone's own browser stays open
if (out) writeFileSync(`${out}/frames.json`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
if (cdp) process.exit(0);
