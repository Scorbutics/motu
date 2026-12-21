// A recorded lagoon: the renderer's lines become a file, and a page asking the same things in the same
// order gets the same answers — its own seq and slot names in them — while anything never asked says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecording, canonical, Conversation, NOT_RECORDED, RecordedSocket, replay } from '../dist/recorded.js';

const PNG = 'iVBORw0KGgo=';
const line = (conn, request, replies) => JSON.stringify({ conn, request, replies });
const lines = [
  line(1, { type: 'display', seq: 1, width: 390, height: 844 }, [{ type: 'settled', seq: 1, slot: '', display: { width: 393 }, environment: { system: 'iOS 18.2' } }]),
  line(1, { type: 'mount', seq: 2, slot: 'x-picker-1', target: 'K.YouPicker', seed: { me: null, members: [] }, screen: { root: 'K.Screen', param: 'picker' } },
    [{ type: 'settled', seq: 2, slot: 'x-picker-1', png: PNG, pngSha256: 'aa', places: { 'x-picker-1': [0, 0, 10, 10] } }]),
  line(1, { type: 'input', seq: 3, slot: 'x-picker-1', action: 'tap', node: 2 },
    [{ type: 'event', seq: 3, slot: 'x-picker-1', name: 'onPick', detail: ['ben'] }, { type: 'settled', seq: 3, slot: 'x-picker-1', png: PNG, pngSha256: 'aa' }]),
  // Another page, another connection: the same first request has its own conversation.
  line(2, { type: 'display', seq: 1 }, [{ type: 'settled', seq: 1, slot: '' }]),
].join('\n');

test('canonical JSON does not depend on key order', () => {
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: null }] }), canonical({ a: [{ c: null, d: 2 }], b: 1 }));
});

test('a page asking what CI asked gets what CI got, under its own names', () => {
  const rec = buildRecording(lines);
  assert.equal(Object.keys(rec.pngs).length, 1, 'a frame seen twice is stored once');
  assert.deepEqual(rec.environment, { system: 'iOS 18.2' });
  const c = new Conversation();
  // Another viewport, another seq numbering, another slot name: the same conversation.
  assert.equal(replay(rec, c, { type: 'display', seq: 7, width: 1280, height: 720 })?.[0].seq, 7);
  const mounted = replay(rec, c, { seq: 8, type: 'mount', slot: 'p', target: 'K.YouPicker', seed: { members: [], me: null }, screen: { param: 'picker', root: 'K.Screen' } });
  assert.equal(mounted?.[0].slot, 'p');
  assert.equal(mounted?.[0].png, PNG);
  assert.deepEqual(mounted?.[0].places, { p: [0, 0, 10, 10] });
  const tapped = replay(rec, c, { type: 'input', seq: 9, slot: 'p', action: 'tap', node: 2 });
  assert.deepEqual(tapped?.map((m) => [m.type, m.seq, m.slot]), [['event', 9, 'p'], ['settled', 9, 'p']]);
});

test('a state CI reached late on a long connection is found by a fresh page that opens only it', () => {
  const long = [
    line(1, { type: 'mount', seq: 1, slot: 'a', target: 'K.List', seed: {} }, [{ type: 'settled', seq: 1, slot: 'a', semantics: { text: 'empty' } }]),
    line(1, { type: 'keys', seq: 2, slot: 'a', values: { n: 1 } }, [{ type: 'settled', seq: 2, slot: 'a', semantics: { text: 'one' } }]),
    line(1, { type: 'unmount', seq: 3, slot: 'a' }, [{ type: 'settled', seq: 3, slot: 'a', unmounted: true }]),
    line(1, { type: 'mount', seq: 4, slot: 'b', target: 'K.List', seed: { n: 2 } }, [{ type: 'settled', seq: 4, slot: 'b', semantics: { text: 'two' } }]),
  ].join('\n');
  const rec = buildRecording(long);
  // Mounted at once with its seed, or mounted empty and then given it: the same state, the same frame.
  assert.equal(replay(rec, new Conversation(), { type: 'mount', seq: 1, slot: 'z', target: 'K.List', seed: { n: 2 } })?.[0].semantics.text, 'two');
  const c = new Conversation();
  replay(rec, c, { type: 'mount', seq: 1, slot: 'y', target: 'K.List', seed: {} });
  assert.equal(replay(rec, c, { type: 'keys', seq: 2, slot: 'y', values: { n: 1 } })?.[0].semantics.text, 'one');
});

test('anything else was never recorded', () => {
  const rec = buildRecording(lines);
  const c = new Conversation();
  replay(rec, c, { type: 'display', seq: 1 });
  assert.equal(replay(rec, c, { type: 'mount', seq: 2, slot: 'p', target: 'K.YouPicker', seed: { me: 'ana' } }), null);
  assert.equal(replay(rec, c, { type: 'input', seq: 3, slot: 'p', action: 'tap', node: 2 }), null);
});

test('the socket answers from the file, and says what it cannot answer', async () => {
  const rec = buildRecording(lines);
  globalThis.fetch = async () => ({ ok: true, json: async () => rec });
  const socket = new RecordedSocket('/__recorded.json');
  await new Promise((open) => { socket.onopen = open; });
  const got = [];
  socket.onmessage = (e) => got.push(JSON.parse(e.data));
  socket.send(JSON.stringify({ type: 'display', seq: 1 }));
  socket.send(JSON.stringify({ type: 'tick', seq: 2, dtMs: 16 }));
  await new Promise((r) => setTimeout(r, 400)); // answered at the renderer's pace
  assert.deepEqual(got.map((m) => [m.type, m.seq]), [['settled', 1], ['error', 2]]);
  assert.equal(got[1].code, 2);
  assert.equal(got[1].message, NOT_RECORDED);
});

test('a recording carried by the page opens after the caller has set its handlers', async () => {
  const rec = buildRecording(lines);
  globalThis.document = { getElementById: (id) => (id === 'motu-native-recording' ? { textContent: JSON.stringify(rec) } : null) };
  const socket = new RecordedSocket('#motu-native-recording');
  const opened = await new Promise((done) => { socket.onopen = () => done(true); setTimeout(() => done(false), 100); });
  assert.equal(opened, true);
  delete globalThis.document;
});

test('a screen asked in another order than CI asked it shows each place in the frame of the whole screen', () => {
  const scr = (param) => ({ root: 'K.Screen', param });
  const settled = (slot, sha, text, places) => ({ type: 'settled', slot, png: sha.repeat(4), pngSha256: sha, at: places[slot], places, semantics: { text, nodes: [{ id: 1, text, bounds: [1, 2, 3, 4] }] } });
  // CI: list first, then plan; each keys after both are mounted. Its final frame was asked from the PLAN.
  const ci = [
    line(1, { type: 'mount', slot: 'l', target: 'K.List', seed: {}, screen: scr('list') }, [settled('l', 'a1', 'list empty', { l: [0, 0, 9, 1], p: [0, 1, 9, 1] })]),
    line(1, { type: 'mount', slot: 'p', target: 'K.Plan', seed: {}, screen: scr('plan') }, [settled('p', 'a2', 'plan empty', { l: [0, 0, 9, 1], p: [0, 1, 9, 1] })]),
    line(1, { type: 'keys', slot: 'l', values: { n: 1 } }, [settled('l', 'a3', 'list one', { l: [0, 0, 9, 2], p: [0, 2, 9, 1] })]),
    line(1, { type: 'keys', slot: 'p', values: { n: 1 } }, [settled('p', 'a4', 'plan one', { l: [0, 0, 9, 2], p: [0, 2, 9, 3] })]),
  ].join('\n');
  const rec = buildRecording(ci);
  const c = new Conversation();
  replay(rec, c, { type: 'mount', slot: 'P', target: 'K.Plan', seed: {}, screen: scr('plan') });
  replay(rec, c, { type: 'mount', slot: 'L', target: 'K.List', seed: {}, screen: scr('list') });
  // The page keys the plan first: that in-between screen (plan one, list empty) was never rendered.
  const [between] = replay(rec, c, { type: 'keys', slot: 'P', values: { n: 1 } }) ?? [];
  assert.equal(between?.semantics.text, 'plan one', 'no frame of that screen: its own answer, as recorded');
  // Then the list: the screen is now as CI's last frame shows it, asked from the other place.
  const [list] = replay(rec, c, { type: 'keys', slot: 'L', values: { n: 1 } }) ?? [];
  assert.equal(list?.semantics.text, 'list one', "the list's own nodes");
  assert.equal(list?.pngSha256, 'a4', 'drawn in the frame of the whole screen as it stands');
  assert.deepEqual(list?.at, [0, 0, 9, 2]);
  assert.deepEqual(list?.places, { L: [0, 0, 9, 2], P: [0, 2, 9, 3] });
  assert.equal(replay(rec, c, { type: 'keys', slot: 'P', values: { n: 2 } }), null, 'never rendered for this place at all');
});

test('a tap is keyed by the node it hits, not by its id: a new composition numbers its nodes anew', () => {
  const nodes = (base) => ({ nodes: [{ id: base, text: 'Ana', role: 'Button' }, { id: base + 1, text: 'Ben', role: 'Button' }] });
  const mount = (seq) => ({ type: 'mount', seq, slot: 'p', target: 'K.People', seed: {} });
  // Recorded: the check mounted it once (ids 10, 11), the crawl mounted it again (ids 50, 51) and tapped Ben.
  const rec = buildRecording([
    line(1, mount(1), [{ type: 'settled', seq: 1, slot: 'p', semantics: nodes(10) }]),
    line(2, mount(1), [{ type: 'settled', seq: 1, slot: 'p', semantics: nodes(50) }]),
    line(2, { type: 'input', seq: 2, slot: 'p', action: 'tap', node: 51 }, [{ type: 'settled', seq: 2, slot: 'p', semantics: nodes(60), picked: 'ben' }]),
  ].join('\n'));
  const c = new Conversation();
  // The page is answered the FIRST recorded mount (ids 10, 11) and taps Ben by the id it was given.
  assert.equal(replay(rec, c, mount(5))?.[0].semantics.nodes[1].id, 11);
  assert.equal(replay(rec, c, { type: 'input', seq: 6, slot: 'p', action: 'tap', node: 11 })?.[0].picked, 'ben');
  assert.equal(replay(rec, new Conversation(), { type: 'input', seq: 6, slot: 'p', action: 'tap', node: 10 }), null, 'nothing mounted: nothing to tap');
});

test('the app replays by its history since launch, a tap keyed by the node it hit', () => {
  const nodes = (base) => ({ nodes: [{ id: base, text: 'Balances', role: 'Button' }, { id: base + 1, text: 'People', role: 'Button' }] });
  const launch = (seq) => ({ type: 'app', seq, action: 'launch', fresh: true });
  const rec = buildRecording([
    line(1, launch(1), [{ type: 'settled', seq: 1, slot: 'app', activity: 'Main', semantics: nodes(10) }]),
    line(2, launch(1), [{ type: 'settled', seq: 1, slot: 'app', activity: 'Main', semantics: nodes(70) }]),
    line(2, { type: 'app', seq: 2, action: 'tap', node: 70 }, [{ type: 'settled', seq: 2, slot: 'app', activity: 'Balances' }]),
  ].join('\n'));
  const c = new Conversation();
  assert.equal(replay(rec, c, launch(4))?.[0].slot, 'app');
  assert.equal(replay(rec, c, { type: 'app', seq: 5, action: 'tap', node: 10 })?.[0].activity, 'Balances');
  // Launched again: the history starts over, and the other button was never tapped.
  replay(rec, c, launch(6));
  assert.equal(replay(rec, c, { type: 'app', seq: 7, action: 'tap', node: 11 }), null);
});
