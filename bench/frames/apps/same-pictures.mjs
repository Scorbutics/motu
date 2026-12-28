// Two painters draw the same frames: node same-pictures.mjs --old <paint-worker.js> [--new <paint-worker.js>]
// [--port 8921] [--only <text>] against `stage.mjs --serve`. Records frames of each app as it moves, has both
// painters draw them, and reports how many pixels differ, and by how much at most (of 255).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const base = `http://127.0.0.1:${arg('port', '8921')}/`;
const files = { old: arg('old'), new: arg('new', new URL('../../../packages/ios-wasm/lagoon/paint-worker.js', import.meta.url).pathname) };
const drag = async (p, x0, y0, x1, y1, n) => { await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= n; i++) { await p.mouse.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); await p.waitForTimeout(12); } await p.mouse.up(); };
const APPS = {
  'Wiggles.Wiggles_iOSApp': async (p) => { await drag(p, 230, 700, 230, 200, 20); await p.waitForTimeout(500); await drag(p, 230, 200, 230, 700, 20); await p.waitForTimeout(600); await p.mouse.click(230, 300); await p.waitForTimeout(1200); await p.mouse.click(71, 79); await p.waitForTimeout(1000); },
  'Game2048.Game': async (p) => { for (const [dx, dy] of [[150, 0], [0, 150], [-150, 0]]) { await drag(p, 230, 480, 230 + dx, 480 + dy, 6); await p.waitForTimeout(400); } },
  'TimingCurves.TimingCurves': async (p) => { await p.mouse.click(95, 727); await p.waitForTimeout(1500); },
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist'] });
let failed = false;
for (const [app, act] of Object.entries(APPS)) {
  if (!app.includes(arg('only', ''))) continue;
  const page = await browser.newPage({ viewport: { width: 460, height: 960 } });
  for (const which of ['old', 'new']) await page.route(`${base}paint-${which}.js`, (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync(files[which], 'utf8') }));
  // The app's own painter, with what it is sent sent on to the page.
  await page.route(`${base}paint-worker.js`, (r) => r.fulfill({ contentType: 'text/javascript', body: `${readFileSync(files.old, 'utf8')}
{ const own = onmessage; onmessage = async (e) => { await own(e); const port = e.data.port; if (!port) return; const drawn = port.onmessage; port.onmessage = (f) => { postMessage({ type: 'recorded', frame: f.data.frame.slice() }); drawn(f); }; }; }` }));
  await page.addInitScript(() => {
    window.recorded = [];
    const Own = window.Worker;
    window.Worker = class extends Own { constructor(...a) { super(...a); this.addEventListener('message', (e) => { if (e.data?.type === 'recorded') window.recorded.push(e.data.frame); }); } };
  });
  await page.goto(`${base}?app=${app}`);
  await page.waitForFunction(() => window.motuIos?.launched, null, { timeout: 45000 });
  await page.waitForTimeout(800);
  await act(page);
  const result = await page.evaluate(async (base) => {
    const all = window.recorded, every = Math.max(1, Math.floor(all.length / 60)), frames = all.filter((_, i) => i % every === 0);
    const painter = async (file) => {
      const w = new Worker(base + file, { type: 'module' }), { port1, port2 } = new MessageChannel();
      let done;
      const next = () => new Promise((ok) => { done = ok; });
      w.onmessage = (e) => { if (e.data.type !== 'recorded') done?.(e.data); };
      const ready = next();
      w.postMessage({ type: 'start', base, port: port2 }, [port2]);
      const said = await ready;
      if (said.type !== 'ready') throw new Error(said.message);
      return async (frame) => {
        const picture = next();
        port1.postMessage({ id: 1, frame: frame.slice() });
        const { bitmap } = await picture;
        const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        g.drawImage(bitmap, 0, 0);
        return g.getImageData(0, 0, bitmap.width, bitmap.height).data;
      };
    };
    const [a, b] = [await painter('paint-old.js'), await painter('paint-new.js')];
    let pixels = 0, differ = 0, over2 = 0, most = 0, worst = -1;
    for (const [i, f] of frames.entries()) {
      const [x, y] = [await a(f), await b(f)];
      pixels += x.length / 4;
      for (let k = 0; k < x.length; k += 4) {
        const d = Math.max(Math.abs(x[k] - y[k]), Math.abs(x[k + 1] - y[k + 1]), Math.abs(x[k + 2] - y[k + 2]));
        if (d) differ++;
        if (d > 2) over2++;
        if (d > most) { most = d; worst = i; }
      }
    }
    return { recorded: all.length, compared: frames.length, pixels, differ, over2, most, worst };
  }, base);
  if (!result.compared) failed = true;
  console.log(app, JSON.stringify(result));
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
