import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LabClient, LabRefusal, channelPair, checkFlows, readManifest, runLabFlows, formatReport } from '../src/index.mjs';
import { callPattern, createBackendLab, declaredCalls, faultSweep, OUTCOMES } from '../src/backend.mjs';
import { connectChannel, listen } from '../src/node.mjs';
import { CHARGE, CUSTOMER, MAIL, declaration, shop } from './fixtures/shop.mjs';

function connect({ backend }) {
  const [motuEnd, productEnd] = channelPair();
  backend.lab.serve(productEnd);
  return new LabClient(motuEnd, { timeoutMs: 2000 });
}
const RECOVER = [{ fire: { action: 'settle' } }, { fire: { action: 'tick', params: { job: 'retry' } } }, { fire: { action: 'settle' } }];
const sweep = (extra = {}) => faultSweep({
  calls: declaredCalls(declaration, ['checkout']),
  enter: { state: 'ordered', params: { amount: 12 } },
  steps: RECOVER,
  expect: { 'order.state': 'done', charges: [12] },
  ...extra,
});
const judge = (product, flows, opts) => runLabFlows({ open: () => connect(product), flows, budgetMs: 50, ...opts });

test('the knobs are the calls assay declares for the named operations, and nothing else', async () => {
  const client = connect(shop());
  const m = await client.describe();
  assert.deepEqual(m.actions.fail.params, { call: [CUSTOMER, MAIL, CHARGE].sort(), outcome: OUTCOMES, times: 'int' });
  assert.deepEqual(m.capabilities, ['reset', 'advance', 'frames']);
  assert.equal(m.actions.elapse, undefined, 'an environment that cannot move time does not say it can');
  await client.enter('ordered', { amount: 12 });
  await assert.rejects(client.fire('fail', { call: 'GET unrelated.test/x', outcome: '503', times: 1 }), (e) => e instanceof LabRefusal && e.code === 'bad-params');
  assert.throws(() => declaredCalls(declaration, ['chekout']), /no operation "chekout"/);
  client.close();
});

test('a declared call matches the real one by its template, whole and literally', () => {
  const p = callPattern('GET pay.test/customers/{id}');
  assert.ok(p.test('GET pay.test/customers/42'));
  for (const no of ['GET pay.test/customers/42/cards', 'GET payXtest/customers/42', 'POST pay.test/customers/42', 'GET pay.test/customers/']) assert.ok(!p.test(no), no);
});

test('one frame is one delivery: nothing runs until asked, and duplicates are a choice', async () => {
  const client = connect(shop());
  await client.describe();
  await client.enter('ordered', { amount: 12 });
  assert.deepEqual([await client.read('order.state'), await client.read('queue')], ['new', ['checkout']]);
  await client.advance(1);
  assert.deepEqual([await client.read('order.state'), await client.read('mails'), await client.read('deliveries')], ['charged', 0, 1]);
  await client.fire('settle-duplicated', { copies: 3 });
  assert.deepEqual([await client.read('order.state'), await client.read('mails'), await client.read('deliveries')], ['done', 1, 4]);
  await assert.rejects(client.advance(1), /nothing is queued/);
  await assert.rejects(client.fire('deliver', { copies: 1 }), /nothing is queued/);
  client.close();
});

test('before a state there is no environment; entering or resetting closes the last one', async () => {
  const product = shop();
  const client = connect(product);
  await client.describe();
  assert.equal(await client.read('order.state'), null);
  await assert.rejects(client.fire('settle'), /enter a state first/);
  await client.enter('ordered', { amount: 1 });
  await client.enter('ordered', { amount: 2 });
  assert.deepEqual(product.opened.map((e) => e.closed), [true, false]);
  await client.reset();
  assert.equal(product.opened[1].closed, true);
  assert.equal(await client.read('deliveries'), null);
  client.close();
});

test('a call nothing answers fails the step, even when the operation swallows the error', async () => {
  const client = connect(shop({ reaches: 'GET nobody.test/secret' }));
  await client.describe();
  await client.enter('ordered', { amount: 12 });
  await assert.rejects(client.fire('settle'), /nothing in this environment answers GET nobody\.test\/secret/);
  client.close();
});

test('what operations touched comes from assay\'s seam, and the ledger is written as its corpus', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-lab-'));
  const corpus = join(dir, 'sub', 'lab.log');
  try {
    const client = connect(shop({ corpus }));
    await client.describe();
    await client.enter('ordered', { amount: 12 });
    await client.fire('fail', { call: CUSTOMER, outcome: '503', times: 1 });
    await client.fire('settle');
    assert.deepEqual([await client.read('effects.writes'), await client.read('effects.calls')], [[], [CUSTOMER]]);
    await client.fire('tick', { job: 'retry' });
    await client.fire('settle');
    assert.deepEqual(await client.read('effects.writes'), ['order_log', 'orders'], 'a database function counts as what it writes');
    const lines = readFileSync(corpus, 'utf8').trim().split('\n');
    assert.ok(lines.every((l) => l.startsWith('@ledger {')));
    assert.equal(JSON.parse(lines[0].slice('@ledger '.length)).target, CUSTOMER);
    client.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.throws(() => createBackendLab({ product: 'x', declaration, corpus: 'x.log' }), /pass `seam` too/);
});

test('the sweep breaks each declared call once, and holds on a backend that recovers', async () => {
  const flows = sweep();
  assert.deepEqual(Object.keys(flows).sort(), [
    `${CUSTOMER} · 503`, `${CUSTOMER} · unreachable`,
    `${MAIL} · 503`, `${MAIL} · reply-lost`, `${MAIL} · unreachable`,
    `${CHARGE} · 503`, `${CHARGE} · reply-lost`, `${CHARGE} · unreachable`,
  ].sort());
  const { lab } = shop().backend;
  assert.deepEqual(checkFlows(flows, readManifest(lab.manifest())), []);
  const report = await judge(shop(), flows, { mutate: false });
  assert.equal(report.exit, 0, formatReport(report));
});

test('the sweep finds the charge repeated when its reply is lost, and only that', async () => {
  const report = await judge(shop({ idempotent: false }), sweep(), { mutate: false });
  assert.equal(report.exit, 1);
  const failed = report.flows.filter((f) => f.status !== 'held');
  assert.deepEqual(failed.map((f) => f.name), [`${CHARGE} · reply-lost`]);
  assert.deepEqual(failed[0].steps.at(-1).mismatches, [{ fact: 'charges', expected: [12], actual: [12, 12] }]);
});

test('a known defect is pinned to what happens, so fixing it breaks the pin', async () => {
  const flows = sweep({ known: { [`${CHARGE} · reply-lost`]: { why: 'charged twice', expect: { charges: [12, 12] } } } });
  assert.equal((await judge(shop({ idempotent: false }), flows, { mutate: false })).exit, 0);
  assert.equal((await judge(shop({ idempotent: true }), flows, { mutate: false })).exit, 1);
});

test('a fault no call met is not a pass, and a stale skip or known entry is refused', async () => {
  const flows = sweep({ calls: [CHARGE, CUSTOMER, 'GET unrelated.test/x'] });
  const pretend = shop();
  pretend.backend.lab.action('fail', { call: [CHARGE, CUSTOMER, 'GET unrelated.test/x'], outcome: OUTCOMES, times: 'int' },
    ({ call, times }) => pretend.opened.at(-1).fail(callPattern(call), { status: 503 }, times));
  const report = await judge(pretend, flows, { mutate: false });
  assert.ok(report.flows.filter((f) => f.name.startsWith('GET unrelated')).every((f) => f.steps.at(-1).mismatches[0].fact === 'faults.unmet'));
  assert.throws(() => sweep({ skip: { 'GET gone.test/x': 'removed' } }), /is not a declared call/);
  assert.throws(() => sweep({ known: { [`${CUSTOMER} · reply-lost`]: { why: '', expect: {} } } }), /is not in the sweep/);
});

test('a named flow is mutated like any lab\'s: the amount it chose is what it checks', async () => {
  const report = await judge(shop(), {
    'an order is charged once': { enter: { state: 'ordered', params: { amount: 12 } }, steps: [{ fire: { action: 'settle' }, expect: { charges: [12] } }] },
  });
  assert.equal(report.exit, 0, formatReport(report));
  assert.deepEqual(report.flows[0].mutation.killed, ['enter.amount']);
});

test('listen: a JS product serves over TCP and announces its port', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-lab-'));
  try {
    const portFile = join(dir, 'port');
    const { port, close } = await listen(shop().backend.lab, { port: 0, portFile });
    assert.equal(Number(readFileSync(portFile, 'utf8')), port);
    const client = new LabClient(await connectChannel('127.0.0.1', port), { timeoutMs: 2000 });
    assert.equal((await client.describe()).product, 'shop');
    client.close();
    close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
