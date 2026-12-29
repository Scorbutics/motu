// A SCREEN IS OPENED AFTER THE ISLANDS, ON THEIR SERVER.
//
// `motu check --runtime` boots one lagoon for its first island and keeps it. That boot bakes the island
// in as the page's target, and the target used to win over `?screen=`: every screen flow then ran on that
// island's region ("nothing clickable is named…"), while `screen-render` still said every screen had
// opened. `motu screen verify` boots its own server, so it never saw either.
//
// THE FIXTURE IS THE DEMO APP, as in lagoon-screen-world.test.mjs; no browser means SKIP, not a failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeLagoonPool, runLagoon, runScreens } from '../src/lagoon/playwright.mjs';

test('a screen opens as itself on a server first booted for an island', async (t) => {
  // On every way out: a server left up by the skip keeps this file's process alive, and the run with it.
  t.after(closeLagoonPool);
  try {
    await runLagoon({ tag: 'x-event-filters', port: 8961, checkRemount: false });
  } catch (err) {
    t.skip(`could not boot the lagoon: ${String(err?.message ?? err).split('\n')[0]}`);
    return;
  }
  const run = await runScreens({
    port: 8962,
    screens: ['home'],
    flows: [{ name: 'the sidebar opens the directory', screen: 'home', steps: [{ click: 'Members', expectScreen: 'directory', expectRender: { 'member-results': 'Allen' } }] }],
  });
  assert.deepEqual(run.screens.map((s) => [s.screen, s.ok, s.error]), [['home', true, null]]);
  assert.deepEqual(run.flows.map((f) => [f.ok, f.error]), [[true, null]]);
});
