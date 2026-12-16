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

test('anything else was never recorded, and the conversation stays off the record after it', () => {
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
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(got.map((m) => [m.type, m.seq]), [['settled', 1], ['error', 2]]);
  assert.equal(got[1].code, 2);
  assert.equal(got[1].message, NOT_RECORDED);
});
