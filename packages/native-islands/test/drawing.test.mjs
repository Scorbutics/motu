// What a screen with no picture yet says it is waiting for: its own requests, nothing estimated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserHealth, drawing, partName, SLOW_STEP_MS, STUCK_STEP_MS } from '../dist/drawing.js';

const display = { seq: 1, type: 'display', at: 100, ms: 50 };
const states = (d) => d.steps.map((s) => `${s.label}: ${s.state}`);

test('the oldest unanswered request is under way, the ones behind it wait', () => {
  const d = drawing([display, { seq: 2, type: 'mount', slot: 'a', target: 'x.BalanceListKt.BalanceList', at: 110 }, { seq: 3, type: 'mount', slot: 'b', target: 'x.PeopleKt.People', at: 110 }], 100, 1150);
  assert.deepEqual(states(d), ['Set the screen size: done', 'Draw the balance list: now', 'Draw the people: todo', 'Show the first picture: todo']);
  assert.equal(d.steps[1].ms, 1000); // since the answer before it
  assert.equal(d.trouble, undefined);
});

test('all answered: what is left is the picture', () => {
  assert.equal(states(drawing([display, { seq: 2, type: 'app', action: 'launch', at: 110, ms: 900 }], 100, 1200)).at(-1), 'Show the first picture: now');
});

test('a refusal is said once nothing is under way, with every reason in the details', () => {
  const bad = (seq, slot) => ({ seq, type: 'mount', slot, target: 'x.AKt.A', at: 110, ms: 5, error: 'NoClassDefFoundError: ViewIsland' });
  const d = drawing([display, bad(2, 'a'), bad(3, 'b')], 100, 300);
  assert.equal(d.trouble.level, 'failed');
  assert.match(d.trouble.text, /and 1 more.*NoClassDefFoundError/);
  assert.equal(d.trouble.detail.match(/NoClassDefFoundError/g).length, 2);
  assert.equal(drawing([bad(2, 'a'), { seq: 3, type: 'mount', slot: 'b', at: 110 }], 100, 300).trouble, undefined);
});

test('no answer for long is slow, then stuck', () => {
  const asked = [{ seq: 2, type: 'app', action: 'launch', at: 100 }];
  assert.equal(drawing(asked, 100, 100 + SLOW_STEP_MS).trouble.level, 'slow');
  const d = drawing(asked, 100, 100 + STUCK_STEP_MS);
  assert.equal(d.trouble.level, 'stuck');
  assert.match(d.trouble.text, /Open the app/);
});

test('a request made again counts once, and another screen\'s earlier ones do not', () => {
  const again = { seq: 9, type: 'mount', slot: 'a', target: 'x.AKt.A', at: 300, ms: 5 };
  const d = drawing([{ ...display, at: 10 }, { ...again, seq: 2, at: 200, error: 'not mounted' }, again], 100, 400);
  assert.deepEqual(states(d), ['Draw the a: done', 'Show the first picture: now']);
});

test('a part is named as a person reads it', () => {
  assert.equal(partName('dev.example.hello.SplitPreviewKt.SplitPreview'), 'split preview');
  assert.equal(partName('com.example.inspect:layout/row_item'), 'row item');
});

test('a renderer that fetches files its request waits for is loading, not stuck', () => {
  assert.equal(browserHealth(0, Infinity), 'ok');
  assert.equal(browserHealth(1_000, 200), 'ok'); // over before anyone wonders
  assert.equal(browserHealth(10_000, 1_100), 'loading');
  assert.equal(browserHealth(STUCK_STEP_MS * 2, 1_100), 'loading');
  assert.equal(browserHealth(10_000, 12_000), 'ok'); // fetched for the request before this one
  assert.equal(browserHealth(STUCK_STEP_MS + 1, 20_000), 'stuck'); // the last file came long ago
});
