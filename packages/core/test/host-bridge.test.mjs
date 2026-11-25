// THE HOST BRIDGE IS OPTIONAL — a region whose islands never navigate must not need one.
//
// `on: { x: (_d, { host }) => host.action(...) }` is the documented way an island's output leaves the
// region. The custom-element path always handed it the warning no-op when the composition root gave no
// bridge; the React path handed it `undefined`, and the first click threw "can't access property
// 'action', host is undefined" in the host app. Both paths now resolve through `resolveHostBridge`.
//
// Run: node --test packages/core/test/host-bridge.test.mjs   (after `node scripts/build-packages.mjs`)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, applyOutput, resolveHostBridge } from '../dist/index.js';

test('no bridge given: the fallback warns instead of throwing', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const host = resolveHostBridge(undefined);
  assert.doesNotThrow(() => host.action('fiche-meeting-confirmed', null));
  assert.doesNotThrow(() => host.navigate('/somewhere'));
  assert.equal(warn.mock.callCount(), 2);
  assert.match(String(warn.mock.calls[0].arguments[0]), /no host bridge configured; action intent -> fiche-meeting-confirmed/);
});

test("a bridge given is the one used, untouched", () => {
  const mine = { navigate() {}, action() {} };
  assert.equal(resolveHostBridge(mine), mine);
});

test("an island's `on` handler calling host.action runs without a configured bridge", (t) => {
  t.mock.method(console, 'warn', () => {});
  let ran = false;
  const spec = {
    slot: 'fiche-meeting',
    element: 'x-fiche-meeting',
    on: { 'meeting-confirmed': (_d, { host }) => { host.action('fiche-meeting-confirmed', null); ran = true; } },
  };
  assert.doesNotThrow(() => applyOutput(spec, 'meeting-confirmed', null, { store: new Store(), host: resolveHostBridge(undefined) }));
  assert.equal(ran, true);
});
