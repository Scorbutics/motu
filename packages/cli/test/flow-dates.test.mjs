// A FLOW'S DATES REACH THE REGION AS DATES.
//
// The region runner speaks the lab protocol, whose wire is JSON: a seeded Date arrived in the page as
// an ISO string, the island threw while formatting it, and every step read "the region rendered
// nothing". Both halves are held here: what the runner SENDS, and what the page makes of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { createLab, channelPair } from '@motujs/lab';
import { driveRegionFlows } from '../src/lagoon/lab-flows.mjs';

const source = stripTypeScriptTypes(readFileSync(new URL('../../react/src/lagoon-lab.ts', import.meta.url), 'utf8'));
// The page half alone: the module around it needs a browser.
const body = source.match(/export (function reviveDates[\s\S]*?\n\})/)?.[1];
const reviveDates = new Function(`${body}; return reviveDates;`)();

const at = new Date('2026-08-19T09:30:00.000Z');

test('seed, seedNow, emit detail and provide all carry their Dates across the wire', async () => {
  const got = {};
  const lab = createLab({ product: 'web-lagoon', resolveFact: () => ({ type: 'string?', read: () => 'shown' }) });
  lab
    .state('region', { id: 'string', seed: 'json?' }, (p) => { got.seed = p.seed; })
    .action('step', { seedNow: 'json?', emit: 'json?', provide: 'json?', click: 'string?', budgetMs: 'int?' }, (st) => {
      if (st.seedNow) got.seedNow = st.seedNow;
      if (st.emit) got.detail = st.emit.detail;
      if (st.provide) got.provide = st.provide;
    })
    .action('remount', {}, () => {}).action('outputs.reset', {}, () => {})
    .fact('keys', 'json', () => ({})).fact('alive', 'bool', () => true).fact('calls', 'json', () => [])
    .fact('calls.mount-mark', 'int', () => 0).fact('outputs', 'json', () => []).fact('suspects', 'json', () => []);
  const [motuEnd, productEnd] = channelPair();
  lab.serve(productEnd);
  const waiting = new Map();
  motuEnd.onLine((line) => { const { id } = JSON.parse(line); waiting.get(id)?.(line); waiting.delete(id); });
  const page = {
    waitForFunction: async () => {}, on() {}, off() {},
    evaluate: (_fn, line) => new Promise((r) => { waiting.set(JSON.parse(line).id, r); motuEnd.send(line); }),
  };
  const value = { session: { startsAt: at, members: [{ joinedAt: at }], title: at.toISOString() }, none: null };
  await driveRegionFlows(page, {
    id: 'r',
    scenarios: [{ name: 'f', seed: value, steps: [
      { emit: { slot: 's', event: 'e', detail: value }, expectRender: { s: 'shown' } },
      { provide: value, expectRender: { s: 'shown' } },
    ] }],
  });
  for (const lane of ['seed', 'seedNow', 'detail', 'provide']) assert.deepEqual(reviveDates(got[lane]), value, lane);
});

test('the page revives every value a flow hands it', () => {
  for (const use of ['p.seed ?? {}', 'st.seedNow', 'st.emit.detail', 'st.provide']) assert.ok(source.includes(`reviveDates(${use})`), use);
});
