// A FLOW WITH ITS OWN WORLD, PLAYED ON A SCREEN REACHED BY CLICKING — in a real browser.
//
// Two faults hid behind each other here, and both were found on a published lagoon by hand:
//
//  1. A world change reopens the screen on view (`onWorldChange` → `openScreen(lastScreenPath)`), and
//     `lastScreenPath` was only written by `openScreen` — never by the app's own navigation. Open the
//     lagoon's bare address (the first screen), click through to another, play a flow that names a
//     world: the view jumped back to the FIRST screen, and the flow refused as "not mounted".
//  2. Reopening the SAME layout is a soft navigation (reconcile in place), but a world change has just
//     disposed every region's store. The islands stayed bound to the stores thrown away, nothing was
//     registered as mounted, and the next flow played there refused with "no island mounted under
//     slot" — on a screen that looked perfectly fine.
//
// THE FIXTURE IS THE DEMO APP (this repo's root project): it declares screens, and `events` has a flow
// in the `slow-backend` world beside flows in the default one. Like lagoon-gallery.test.mjs, an
// environment that cannot boot it SKIPS with the reason — "could not run" is not "contradicted".
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');
const RUN = resolve(REPO, 'packages/cli/src/run.mjs');
const PORT = 8953;
const BASE = `http://127.0.0.1:${PORT}/`;

const WORLD_FLOW = 'a slow calendar does not tell you that you booked nothing';
const DEFAULT_FLOW = 'a full event refuses the RSVP';

function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((ok, fail) => {
    const tryOnce = () => {
      const sock = createConnection({ port, host: '127.0.0.1' });
      sock.once('connect', () => {
        sock.destroy();
        ok();
      });
      sock.once('error', () => {
        sock.destroy();
        if (Date.now() > deadline) fail(new Error(`nothing opened port ${port} in ${timeoutMs}ms`));
        else setTimeout(tryOnce, 250);
      });
    };
    tryOnce();
  });
}

let server = null;
let browser = null;
let page = null;
let unavailable = null;

test.before(async () => {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (err) {
    unavailable = `playwright is not installed here (${err.message})`;
    return;
  }
  server = spawn(process.execPath, [RUN, 'lagoon', 'serve', '--port', String(PORT)], {
    cwd: REPO,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));
  server.once('error', (err) => (unavailable = `could not spawn the lagoon server: ${err.message}`));
  try {
    await waitForPort(PORT, 120000);
    browser = await chromium.launch();
    page = await browser.newPage();
  } catch (err) {
    unavailable = `${err.message}\n--- lagoon serve said ---\n${serverLog.slice(-1500)}`;
  }
}, { timeout: 180000 });

test.after(async () => {
  await browser?.close().catch(() => {});
  server?.kill();
});

function guard(t) {
  if (unavailable) {
    t.skip(`lagoon unavailable — ${unavailable}`);
    return true;
  }
  return false;
}

/** The bare address, then the app's own Events link — the way a person reaches the screen. */
async function onEventsByClicking() {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__motuLagoonControl?.current().region === 'screen:home', null, { timeout: 60000 });
  await page.evaluate(() => {
    const link = [...document.querySelectorAll('a,button')].find((e) => e.textContent.trim() === 'Events');
    if (!link) throw new Error('the app shows no Events link on its first screen');
    link.click();
  });
  await page.waitForFunction(() => window.__motuLagoonControl.current().region === 'screen:events', null, { timeout: 10000 });
}

const play = (name) =>
  page.evaluate(async (n) => {
    const c = window.__motuLagoonControl;
    const out = await c.playState({ region: 'events', kind: 'flow', name: n });
    return { ok: out.ok, error: out.error ?? null, screen: c.current().region, world: c.current().world, search: location.search };
  }, name);

test('a flow naming a world stays on the screen the app navigated to', { timeout: 120000 }, async (t) => {
  if (guard(t)) return;
  await onEventsByClicking();
  const out = await play(WORLD_FLOW);
  assert.equal(out.screen, 'screen:events', 'the world change reopened another screen');
  assert.equal(out.world, 'slow-backend');
  assert.deepEqual([out.ok, out.error], [true, null]);
  assert.match(out.search, /screen=events/);
});

test('after a world change on a screen, the next flow finds the islands it drives', { timeout: 120000 }, async (t) => {
  if (guard(t)) return;
  await onEventsByClicking();
  assert.equal((await play(WORLD_FLOW)).ok, true);
  // Back to the default world: a second world change, and a flow whose first step drives `event-list`.
  const out = await play(DEFAULT_FLOW);
  assert.equal(out.screen, 'screen:events');
  assert.equal(out.world, 'default');
  assert.deepEqual([out.ok, out.error], [true, null]);
  const slots = await page.evaluate(() => [
    ...new Set([...document.querySelectorAll('[data-motu-region="events"][data-motu-slot]')].map((e) => e.getAttribute('data-motu-slot'))),
  ]);
  assert.ok(slots.includes('event-list'), `events' islands are not registered after the remount: ${slots.join(', ') || 'none'}`);
});
