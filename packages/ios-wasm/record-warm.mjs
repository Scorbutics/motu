#!/usr/bin/env node
// The frames an app's painter should draw before anyone looks: node record-warm.mjs --out <dir> [--port 8921],
// against `stage.mjs --serve`. A shape drawn for the first time makes Skia build a program for it, 15 to 40 ms
// in the middle of an animation, and which one depends on its size, colours, opacity and clip together. This
// plays each app, keeps the frames that built one, and `stage.mjs --warm <dir>` ships them for the painter to
// draw, unseen, while the engine loads. PLAYWRIGHT: playwright's index.js.
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const base = `http://127.0.0.1:${arg('port', '8921')}/`, out = arg('out');
if (!out) { console.error('record-warm: --out is required'); process.exit(2); }
const drag = async (p, x0, y0, x1, y1, n) => { await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= n; i++) { await p.mouse.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); await p.waitForTimeout(12); } await p.mouse.up(); };
const APPS = {
  'Wiggles.Wiggles_iOSApp': async (p) => { await drag(p, 230, 700, 230, 200, 20); await p.waitForTimeout(500); await drag(p, 230, 200, 230, 700, 20); for (const y of [300, 440]) { await p.waitForTimeout(500); await p.mouse.click(230, y); await p.waitForTimeout(1200); await drag(p, 230, 700, 230, 400, 15); await p.waitForTimeout(400); await p.mouse.click(71, 79); await p.waitForTimeout(700); } },
  'Game2048.Game': async (p) => { for (let k = 0; k < 40; k++) { const [dx, dy] = [[150, 0], [0, 150], [-150, 0], [0, -150]][k % 4]; await drag(p, 230, 480, 230 + dx, 480 + dy, 6); await p.waitForTimeout(260); } },
  'TimingCurves.TimingCurves': async (p) => { for (const x of [110, 190, 290, 370]) { await p.mouse.click(x, 170); await p.waitForTimeout(400); } await p.mouse.click(95, 727); await p.waitForTimeout(2500); await drag(p, 270, 727, 215, 727, 8); await p.waitForTimeout(400); },
  'Skailer.SkailerApp': async (p) => { await drag(p, 230, 700, 230, 300, 20); await p.waitForTimeout(500); await drag(p, 230, 300, 230, 700, 20); await p.waitForTimeout(500); await p.mouse.click(120, 250); await p.waitForTimeout(3000); },
  'Expenso_iOS.App': async (p) => { await p.mouse.click(383, 808); await p.waitForTimeout(1200); await p.mouse.click(200, 268); await p.waitForTimeout(800); await p.mouse.click(200, 268); await p.waitForTimeout(800); await p.mouse.click(230, 819); await p.waitForTimeout(800); },
  'GoCycling.App': async (p) => { for (const x of [151, 250, 349, 51]) { await p.mouse.click(x, 834); await p.waitForTimeout(1200); } },
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist'] });
const recorded = await Promise.all(Object.entries(APPS).map(async ([app, act]) => {
  const page = await browser.newPage({ viewport: { width: 460, height: 960 } });
  // Nothing drawn ahead, and each frame's programs counted.
  await page.route(`${base}paint-worker.js`, async (r) => r.fulfill({ contentType: 'text/javascript', body: `{ const P = WebGL2RenderingContext.prototype, link = P.linkProgram; globalThis.motuLinked = 0; P.linkProgram = function (...a) { globalThis.motuLinked++; return link.apply(this, a); }; globalThis.motuCold = true; }
${await (await r.fetch()).text()}
{ const own = onmessage; onmessage = async (e) => { await own(e); const port = e.data.port; if (!port) return; const drawn = port.onmessage; port.onmessage = async (f) => { const copy = f.data.frame.slice(), before = globalThis.motuLinked; await drawn(f); if (globalThis.motuLinked > before) postMessage({ type: 'kept', frame: copy }); }; }; }` }));
  await page.addInitScript(() => { window.kept = []; const Own = window.Worker; window.Worker = class extends Own { constructor(...a) { super(...a); this.addEventListener('message', (e) => { if (e.data?.type === 'kept') window.kept.push(e.data.frame); }); } }; });
  await page.goto(`${base}?app=${app}`);
  await page.waitForFunction(() => window.motuIos?.launched, null, { timeout: 45000 });
  await page.waitForTimeout(800);
  await act(page);
  const frames = await page.evaluate(() => window.kept.map((f) => { let s = ''; for (let i = 0; i < f.length; i += 0x8000) s += String.fromCharCode(...f.subarray(i, i + 0x8000)); return btoa(s); }));
  return [app, frames.map((f) => Buffer.from(f, 'base64'))];
}));
await browser.close();
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.osdl')) rmSync(join(out, f));
for (const [app, frames] of recorded) {
  frames.forEach((f, i) => writeFileSync(join(out, `${app}-${String(i).padStart(2, '0')}.osdl`), f));
  console.log(`${app}: ${frames.length} frames, ${Math.round(frames.reduce((n, f) => n + f.length, 0) / 1024)} kB`);
}
