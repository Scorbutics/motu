// The phone while it opens: which of the three moments a renderer's step belongs to, how far the tide is in,
// and when a wait is said to be wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootLog, bootScene, phaseOf, QUIET_MS, STALLED_MS, UNANSWERED_MS } from '../dist/boot.js';
import { appIdentity } from '../dist/identity.js';
import { BROWSER_BOOT, IOS_BROWSER_BOOT, JAVA_KEPT_LABEL, PROCESS_BOOT } from '../dist/protocol.js';

const boot = (table, id, more = {}) => {
  const steps = table.map(([sid, label, weight]) => ({ id: sid, label, weight }));
  return { inBrowser: table !== PROCESS_BOOT, system: 'Android', steps, current: steps.findIndex((s) => s.id === id), started: 0, since: 0, ready: false, ...more };
};
const here = { platform: 'android', app: true, place: 'server', command: 'npx start', online: true };

test('every step of every renderer belongs to one moment, and the moments never go back', () => {
  for (const table of [BROWSER_BOOT, IOS_BROWSER_BOOT, PROCESS_BOOT]) {
    const phases = table.map(([id]) => phaseOf(id));
    assert.deepEqual([...new Set(phases)], ['ready', 'start', 'open']);
    const order = phases.map((p) => ['ready', 'start', 'open'].indexOf(p));
    assert.deepEqual(order, [...order].sort());
  }
});

test('the tide only rises from step to step, and is in when the app opens', () => {
  for (const table of [BROWSER_BOOT, IOS_BROWSER_BOOT, PROCESS_BOOT]) {
    let last = -1;
    for (const [id] of table) for (const t of [0, 1_000, 9_000]) {
      const { tide } = bootScene(boot(table, id), undefined, t, here);
      assert.ok(tide >= last && tide <= 1, `${id} at ${t} ms: ${tide} after ${last}`);
      last = tide;
    }
    assert.equal(last, 1);
  }
});

test('nothing technical is said while all goes well', () => {
  const words = BROWSER_BOOT.map(([id]) => bootScene(boot(BROWSER_BOOT, id), undefined, 500, here));
  assert.deepEqual([...new Set(words.map((w) => w.title))], ['Getting the phone ready', 'Starting Android', 'Opening the app']);
  for (const w of words) assert.doesNotMatch(`${w.title} ${w.note}`, /java|renderer|runtime|framework|activity/i);
});

test('what is said is true of where the app runs', () => {
  const note = (b, c = {}) => bootScene(b, undefined, 500, { ...here, ...c }).note;
  assert.match(note(boot(BROWSER_BOOT, 'jvm')), /on your device/);
  assert.match(note(boot(PROCESS_BOOT, 'android')), /on the server/);
  assert.match(note(boot(PROCESS_BOOT, 'android'), { place: 'computer' }), /on this computer/);
  const kept = boot(BROWSER_BOOT, 'runtime');
  kept.steps[1].label = JAVA_KEPT_LABEL;
  assert.match(note(kept), /Looking/);
  assert.match(bootScene(kept, undefined, 3_000, here).note, /Nothing to download/);
  // Part of it kept, and the app still coming: never said to be here.
  assert.match(note({ ...kept, bytes: 1e6, total: 90e6 }), /The rest is downloading/);
  assert.equal(bootScene(boot(IOS_BROWSER_BOOT, 'start'), undefined, 500, { ...here, platform: 'ios' }).title, 'Starting the app');
});

test('a download that stopped is said, and one that moves is not', () => {
  const b = boot(BROWSER_BOOT, 'runtime', { bytes: 1e6 });
  assert.equal(bootScene(b, undefined, 60_000, { ...here, idleSince: 59_000 }).trouble, undefined);
  // Unknown is not stalled: a renderer that reports no traffic is not accused of having none.
  const quiet = bootScene(b, undefined, QUIET_MS + 1, here);
  assert.deepEqual([quiet.trouble, quiet.slow, quiet.tide > 0], [undefined, true, true]);
  assert.equal(bootScene(b, undefined, QUIET_MS - 1, here).slow, undefined);
  const s = bootScene(b, undefined, 60_000, { ...here, idleSince: 60_000 - STALLED_MS - 1 });
  assert.equal(s.trouble, 'stuck');
  assert.match(s.note, /download has stopped/);
  assert.match(bootScene(b, undefined, 60_000, { ...here, online: false, idleSince: 0 }).note, /offline/);
});

test('a download of a known size is counted, moves the tide, and is 100 only when all of it is here', () => {
  const at = (bytes) => bootScene(boot(BROWSER_BOOT, 'runtime', { bytes, total: 120e6 }), undefined, 9_000, here);
  assert.deepEqual(at(51e6).load, { percent: 42, text: '51 of 120 MB' });
  assert.equal(at(119.9e6).load.percent, 99);
  assert.equal(at(120e6).load.percent, 100);
  assert.match(at(120e6).note, /Unpacking/);
  assert.ok(at(60e6).tide > at(10e6).tide);
  const next = bootScene(boot(BROWSER_BOOT, 'jvm', { bytes: 120e6, total: 120e6 }), undefined, 0, here);
  assert.ok(next.tide >= at(120e6).tide && next.load === undefined);
  assert.equal(bootScene(boot(BROWSER_BOOT, 'runtime', { bytes: 5e6 }), undefined, 500, here).load, undefined, 'no size, no percentage');
});

test('a renderer that never answers says how to start one, on this computer only', () => {
  const b = boot(PROCESS_BOOT, 'connecting');
  assert.equal(bootScene(b, undefined, UNANSWERED_MS - 1, here).trouble, undefined);
  assert.match(bootScene(b, undefined, UNANSWERED_MS + 1, { ...here, place: 'computer' }).note, /npx start/);
  assert.doesNotMatch(bootScene(b, undefined, UNANSWERED_MS + 1, here).note, /npx start/);
});

test('a failure is said in its first line, and the details keep all of it with every step', () => {
  const b = boot(BROWSER_BOOT, 'framework', { failed: 'out of memory\n  at Heap.grow', bytes: 12e6, cpu: 0.4 });
  const s = bootScene(b, undefined, 500, here);
  assert.equal(s.trouble, 'failed');
  assert.equal(s.note, 'out of memory');
  const log = bootLog(b, undefined, 500);
  for (const [, label] of BROWSER_BOOT) assert.ok(log.includes(label), label);
  assert.match(log, /Loading the Android framework: failed/);
  assert.match(log, /12\.0 MB/);
  assert.match(log, /at Heap\.grow/);
});

test('the app itself: slow is a line under its name, stuck and refused are trouble', () => {
  const b = boot(BROWSER_BOOT, 'screen', { ready: true });
  const d = (level) => ({ steps: [], trouble: { level, text: 'Open the app: no such Activity', detail: 'all of it' } });
  assert.deepEqual([bootScene(b, d('slow'), 0, here).trouble, bootScene(b, d('slow'), 0, here).note], [undefined, 'This is taking longer than usual']);
  assert.equal(bootScene(b, d('stuck'), 0, here).trouble, 'stuck');
  assert.match(bootScene(b, d('failed'), 0, here).note, /no such Activity/);
  assert.match(bootLog(b, d('failed'), 0), /all of it/);
});

test('whose app: the project\'s, one of several by where it starts, else the iOS module', () => {
  const icon = 'data:image/png;base64,AA';
  const baked = { name: 'Shop', icon, apps: { 'Game2048.Game': { name: '2048' } } };
  assert.deepEqual(appIdentity('.Main', 'android', baked), { name: 'Shop', icon });
  assert.deepEqual(appIdentity('Game2048.Game', 'ios', baked), { name: '2048' }); // never another app's icon
  assert.deepEqual(appIdentity('Wiggles.Wiggles_iOSApp', 'ios', {}), { name: 'Wiggles' });
  assert.deepEqual(appIdentity('com.shop.Main', 'android', undefined), {});
  assert.deepEqual(appIdentity(null, 'android', { icon: 'https://elsewhere/icon.png' }), {});
});
