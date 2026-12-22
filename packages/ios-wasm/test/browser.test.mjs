// The page in headless Chromium: the engine's module boots in the app worker, the render worker draws
// HeadlessWasmExample's view (with a counter) on the canvas, and a tap — a pointer on the canvas, the
// keyboard, or an NRP `input` from a lagoon on another origin — changes its state.
//
//   node --test test/            needs the module built (OpenSwiftUI: Scripts/build_wasm.sh --product
//                                HeadlessWasmBrowser) and Playwright's Chromium; skipped without them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, defaults } from '../serve.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 8791, LAGOON_PORT = 8792;
const PAGE = `http://127.0.0.1:${PORT}`;
const BOOT = 180_000; // a debug build of the module is ~180 MB

let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {}
const skip = !chromium ? 'Playwright is not installed' : !existsSync(defaults.module) ? `no module at ${defaults.module}` : false;

let servers = [], browser = null;
before(async () => {
  if (skip) return;
  servers = await Promise.all([
    serve({ port: PORT }),
    serve({ port: LAGOON_PORT, root: join(HERE, 'fixtures') }),
    serve({ port: PORT + 10, isolated: false }),
  ]);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  for (const s of servers) s.close();
});

async function open(url) {
  const page = await browser.newPage({ viewport: { width: 500, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.motuIos?.ready || window.motuIos?.failed, null, { timeout: BOOT });
  assert.equal(await page.evaluate(() => window.motuIos.failed), null);
  return { page, errors };
}

const texts = (page) => page.evaluate(() => window.motuIos.drawn.texts);
const waitForText = (page, text) => page.waitForFunction((t) => window.motuIos.drawn?.texts.includes(t), text, { timeout: 20_000 });
/** The rounded rect's colour: the middle of the space between "Taps: n" and the button, in points. */
async function rectColour(page) {
  const nodes = await page.evaluate(() => window.motuIos.settled.semantics.nodes);
  const scale = await page.evaluate(() => window.motuIos.drawn.scale);
  const taps = nodes.find((n) => n.text.startsWith('Taps')), button = nodes.find((n) => n.text === 'Tap me');
  const x = (taps.bounds[0] + taps.bounds[2] / 2) / scale;
  const y = ((taps.bounds[1] + taps.bounds[3]) + button.bounds[1]) / 2 / scale;
  return page.evaluate(([px, py]) => window.motuIos.pixel(px, py), [x, y]);
}
const isBlue = ([r, g, b]) => b > 200 && r < 60;
const isOrange = ([r, g, b]) => r > 200 && g > 100 && g < 200 && b < 60;

test('the example view is drawn and a tap on the canvas changes its state', { skip, timeout: BOOT + 60_000 }, async () => {
  const { page, errors } = await open(`${PAGE}/`);
  await waitForText(page, 'Taps: 0');
  assert.deepEqual(await texts(page), ['Hello from OpenSwiftUI', 'Taps: 0', 'Tap me']);
  assert.ok(isBlue(await rectColour(page)), 'the rect starts blue');

  // A finger on the button: down and up at its centre, in CSS pixels on the canvas.
  const button = (await page.evaluate(() => window.motuIos.settled.semantics.nodes)).find((n) => n.text === 'Tap me');
  const box = await page.locator('#screen').boundingBox();
  const scale = await page.evaluate(() => window.motuIos.drawn.scale);
  const x = box.x + (button.bounds[0] + button.bounds[2] / 2) / scale, y = box.y + (button.bounds[1] + button.bounds[3] / 2) / scale;
  await page.mouse.click(x, y);
  await waitForText(page, 'Taps: 1');
  assert.ok(isOrange(await rectColour(page)), 'the rect is orange after an odd number of taps');
  assert.deepEqual(await page.evaluate(() => window.motuIos.events.map((e) => [e.type, e.name, e.detail])), [['event', 'tapped', [1]]]);

  // A tap beside the button changes nothing.
  await page.mouse.click(box.x + 10, box.y + 10);
  await page.waitForTimeout(300);
  assert.ok((await texts(page)).includes('Taps: 1'));
  assert.deepEqual(errors, []);
  await page.close();
});

test('the keyboard reaches the button: Tab focuses it, Space taps it', { skip, timeout: BOOT + 60_000 }, async () => {
  const { page } = await open(`${PAGE}/?seed.start=4&seed.title=%22Keys%22`);
  await waitForText(page, 'Taps: 4');
  assert.ok((await texts(page)).includes('Keys'));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await waitForText(page, 'Taps: 5');
  await page.keyboard.press('Enter');
  await waitForText(page, 'Taps: 6');
  await page.close();
});

test('a lagoon on another origin drives it over postMessage, as the Android web lagoon does', { skip, timeout: BOOT + 60_000 }, async () => {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${LAGOON_PORT}/lagoon.html?renderer=${encodeURIComponent(PAGE)}`);
  await page.waitForFunction(() => window.lagoon.ready || window.lagoon.failed, null, { timeout: BOOT });
  const lagoon = await page.evaluate(() => ({ failed: window.lagoon.failed, credit: window.lagoon.credit, steps: window.lagoon.progress.map((p) => p.step) }));
  assert.equal(lagoon.failed, null);
  assert.match(lagoon.credit, /OpenSwiftUI/);
  assert.deepEqual(lagoon.steps, ['download', 'instantiate']);

  const send = (m) => page.evaluate((message) => window.lagoon.send(message), m);
  const hello = await send({ type: 'hello', v: 0 });
  assert.equal(hello.type, 'ready');
  assert.equal(hello.platform, 'ios');

  // The seed, a settled frame as a PNG with the semantics.
  const mounted = await send({ type: 'mount', slot: 'card', target: 'HeadlessWasmBrowser.CounterCard', seed: { title: 'From the lagoon', start: 2 } });
  assert.equal(mounted.type, 'settled');
  assert.equal(mounted.frame, 'png');
  assert.ok(mounted.png.length > 1000);
  assert.match(mounted.pngSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(mounted.semantics.nodes.map((n) => n.text), ['From the lagoon', 'Taps: 2', 'Tap me', 'wave']);

  // A tap by node: the declared output comes back as an event before the settled frame.
  const button = mounted.semantics.nodes.find((n) => n.clickable);
  const tapped = await send({ type: 'input', slot: 'card', action: 'tap', node: button.id });
  assert.equal(tapped.type, 'settled');
  assert.ok(tapped.semantics.nodes.some((n) => n.text === 'Taps: 3'));
  assert.notEqual(tapped.pngSha256, mounted.pngSha256);
  const events = await page.evaluate(() => window.lagoon.replies.filter((r) => r.type === 'event'));
  assert.deepEqual(events.map((e) => [e.name, e.detail]), [['tapped', [3]]]);

  // Set state: new keys for the same island.
  const keyed = await send({ type: 'keys', slot: 'card', values: { title: 'New title' } });
  assert.ok(keyed.semantics.nodes.some((n) => n.text === 'New title'));

  // Errors come back as NRP errors.
  const missing = await send({ type: 'mount', slot: 'x', target: 'Nope' });
  assert.equal(missing.type, 'error');
  await page.close();
});

test('without cross-origin isolation the page says so instead of starting', { skip, timeout: 60_000 }, async () => {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${PORT + 10}/`);
  await page.waitForFunction(() => window.motuIos?.failed, null, { timeout: 10_000 });
  assert.match(await page.evaluate(() => window.motuIos.failed), /cross-origin isolated/);
  await page.close();
});
