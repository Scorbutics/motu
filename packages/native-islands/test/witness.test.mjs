// What the app did, beyond its frame, as the device's panel says it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { witnessLines } from '../dist/protocol.js';

test('every witness becomes a line a person reads, nothing when there is none', () => {
  assert.deepEqual(witnessLines(undefined), []);
  assert.deepEqual(witnessLines({
    logs: [{ level: 'I', tag: 'Ledger', text: 'saved 12 expenses' }],
    logsMore: 3,
    files: [{ path: 'shared_prefs/ledger.xml', change: 'changed', bytes: 2727 }, { path: 'files/tmp.json', change: 'removed' }],
    db: [{ file: 'settle.db', table: 'expense', rows: 13, was: 12 }],
    network: [{ url: 'https://api.example.org/sync' }],
  }), [
    'Log I/Ledger: saved 12 expenses',
    'Log: 3 more line(s)',
    'File changed: shared_prefs/ledger.xml (2727 B)',
    'File removed: files/tmp.json',
    'Database settle.db: expense 12 → 13 row(s)',
    'Network: https://api.example.org/sync',
  ]);
});

test('a file opens on its text, a long log line on itself; short lines have nothing more', async () => {
  const { witnessEntries } = await import('../dist/protocol.js');
  const long = 'x'.repeat(200);
  const [log, file, short] = witnessEntries({
    logs: [{ level: 'W', tag: 'T', text: long }],
    files: [{ path: 'shared_prefs/ledger.xml', change: 'changed', bytes: 12, text: '<map></map>' }],
    network: [{ url: 'https://a.example' }],
  });
  assert.equal(log.text.length, 160);
  assert.equal(log.detail, long);
  assert.deepEqual(file, { text: 'File changed: shared_prefs/ledger.xml (12 B)', detail: '<map></map>' });
  assert.deepEqual(short, { text: 'Network: https://a.example' });
});
