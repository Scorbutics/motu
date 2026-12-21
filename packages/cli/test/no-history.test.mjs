// `no-history`: the GLOBAL history/location is the host's; a name the island binds itself is not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { staticChecks } from '../src/commands/verify/island-static.mjs';

function run(code) {
  const dir = mkdtempSync(join(tmpdir(), 'motu-no-history-'));
  const file = join(dir, 'Island.tsx');
  writeFileSync(file, code);
  const errors = [];
  staticChecks({ error: (id, msg) => errors.push(`${id}: ${msg}`), ok() {}, warn() {} }, file, 'Island');
  return errors.filter((e) => e.startsWith('no-history'));
}

test('the global history and location are still refused', () => {
  assert.equal(run('export function Island() { history.back(); return null; }').length, 1);
  assert.equal(run('export function Island() { window.history.go(-1); return null; }').length, 1);
  assert.equal(run('export function Island() { const p = location.pathname; return p; }').length, 1);
  assert.equal(run('export function Island() { history.pushState({}, ""); return null; }').length, 2);
});

test('a prop or local named history/location is the island’s own', () => {
  assert.deepEqual(run('export function Island({ history = { status: "x" } }) { return history.status; }'), []);
  assert.deepEqual(run('export function Island(history: { s: string }) { return history.s; }'), []);
  assert.deepEqual(run('export function Island() { const location = { city: "Lyon" }; return location.city; }'), []);
});
