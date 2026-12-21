// `what-if-reach` must not claim "no flow reaches it" over flows the chart could not replay: a flow
// that names a WORLD only means something in that world, and the chart replays in the mounted one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whatIfReachCheck } from '../src/commands/verify/region-flows.mjs';

function run(chart) {
  const warns = [];
  whatIfReachCheck({ warn: (id, m) => warns.push(m), ok() {}, skip() {}, error() {} }, chart);
  return warns;
}
const unreached = { slot: 'site-history', name: 'empty', status: 'unreached', nearest: null, reachedBy: [] };

test('an unreached what-if names the world flows it could not count', () => {
  const [w] = run({ whatIfs: [unreached], flows: [{ name: 'a', steps: 1, ok: true }, { name: 'b', steps: 1, ok: true, world: 'fresh' }] });
  assert.match(w, /no flow reaches it — not counting 1 flow\(s\) that run in a world \(fresh\)/);
});

test('without world flows the verdict is unchanged', () => {
  const [w] = run({ whatIfs: [unreached], flows: [{ name: 'a', steps: 1, ok: true }] });
  assert.match(w, /no flow reaches it$/);
});
