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

// ── a delivery stopped halfway ──

const held = async (opts) => {
  const product = shop({ holds: true, ...opts });
  const client = connect(product);
  await client.describe();
  await client.enter('ordered', { amount: 12 });
  return { client, order: product.opened.at(-1) };
};

test('without `holds` and `after`, a lab does not say it can do either', async () => {
  const { actions, facts } = await connect(shop()).describe();
  assert.deepEqual([actions.hold, actions.release, facts.held, actions.fail.params.after], [undefined, undefined, undefined, undefined]);
});

test('a held call stops a delivery halfway: what it did so far is read, and it goes on once released', async () => {
  const { client } = await held();
  await client.fire('hold', { call: CHARGE });
  await client.fire('settle');
  assert.deepEqual([await client.read('held'), await client.read('order.state'), await client.read('charges')], [[CHARGE], 'busy', []]);
  await client.fire('release');
  assert.deepEqual([await client.read('held'), await client.read('order.state'), await client.read('charges')], [[], 'charged', [12]]);
  await client.fire('settle');
  assert.equal(await client.read('order.state'), 'done');
  client.close();
});

test('another request arrives while one is held: the race a whole delivery never shows', async () => {
  const { client } = await held();
  await client.fire('hold', { call: CHARGE });
  await client.fire('settle');
  await client.fire('settle');
  await assert.rejects(client.fire('deliver', { copies: 1 }), /nothing is queued/);
  await client.fire('fail', { call: CHARGE, outcome: '503', times: 1 });
  await client.fire('release');
  assert.equal(await client.read('order.state'), 'new', 'the fault chosen while it waited is what it met');
  client.close();
});

test('release answers the oldest and keeps holding the next; more than are held is refused', async () => {
  const { client } = await held();
  await assert.rejects(client.fire('release'), /nothing is held/);
  await client.fire('hold', { call: CUSTOMER });
  await client.fire('hold', { call: CHARGE });
  await client.fire('settle');
  assert.deepEqual(await client.read('held'), ['GET pay.test/customers/42']);
  await assert.rejects(client.fire('release', { times: 2 }), (e) => e.param === 'times' && /only 1 call/.test(e.message));
  await client.fire('release', { times: 1 });
  assert.deepEqual(await client.read('held'), [CHARGE]);
  await client.fire('release', { times: 1 });
  assert.equal(await client.read('order.state'), 'charged');
  client.close();
});

test('a delivery that throws after its release fails the step that released it', async () => {
  const product = shop({ holds: true });
  const client = connect(product);
  await client.describe();
  await client.enter('ordered', { amount: 12 });
  const env = product.opened.at(-1);
  env.deliver = async () => { env.queued = async () => []; await new Promise((go) => { env.held = () => ['x']; env.release = () => { env.held = () => []; go(); }; }); throw new Error('it broke'); };
  await client.fire('hold', { call: CHARGE });
  await client.fire('deliver', { copies: 1 });
  await assert.rejects(client.fire('release'), /it broke/);
  client.close();
});

test('`after` breaks a later call, in a step and in the sweep', async () => {
  const { client } = await held({ idempotent: false });
  await client.fire('fail', { call: CHARGE, outcome: '503', times: 1, after: 1 });
  await client.fire('settle');
  assert.deepEqual([await client.read('charges'), await client.read('faults.unmet')], [[12], [String(callPattern(CHARGE))]], 'the first charge went through');
  await assert.rejects(client.fire('fail', { call: CHARGE, outcome: '503', times: 1, after: -1 }), (e) => e.param === 'after');
  client.close();

  const flows = sweep({ calls: [CHARGE, MAIL], outcomes: ['503'], after: { [CHARGE]: [0, 1] } });
  assert.deepEqual(Object.keys(flows), [`${CHARGE} · 503`, `${CHARGE} · 503 · after 1`, `${MAIL} · 503`]);
  const report = await judge(shop({ holds: true }), flows, { mutate: false });
  assert.deepEqual(report.flows.map((f) => f.status), ['held', 'failed', 'held']);
  assert.equal(report.flows[1].steps.at(-1).mismatches[0].fact, 'faults.unmet', 'a position the scenario never reaches is not a pass');
  assert.throws(() => sweep({ after: { 'GET gone.test/x': [1] } }), /after: .* is not a declared call/);
});

test('a backend handler can settle, on an async condition too, and an unanswered call still fails it', async () => {
  const product = shop();
  let over = false;
  product.backend.action('by-itself', {}, (_p, _env, { settled }) => { setTimeout(() => { over = true; }, 60); settled(async () => over); });
  product.backend.action('reaching', {}, (_p, env, { settled }) => { let n = 0; settled(async () => { if (++n < 3) return false; env.undeclared().push('GET nobody.test/late'); return true; }); });
  const client = connect(product);
  await client.describe();
  await client.enter('ordered', { amount: 1 });
  await client.fire('by-itself');
  assert.equal(over, true, 'a promise is not an answer');
  await assert.rejects(client.fire('reaching'), /nothing in this environment answers GET nobody\.test\/late/);
  client.close();
});

test('a backend says what is real around it, and cannot leave out a call it makes', () => {
  const make = (world) => createBackendLab({ product: 'x', declaration, operations: ['checkout'], world }).state('s', {}, () => ({})).lab.manifest();
  const world = { Payments: { is: 'mocked', calls: [CHARGE, CUSTOMER] }, Mail: { is: 'mocked', calls: [MAIL] }, Database: { is: 'replaced', note: 'SQLite, PostgreSQL in production' } };
  assert.deepEqual(make(world).world, world);
  assert.throws(() => make({ Payments: world.Payments }), /nothing says what answers POST mail\.test\/send/);
  assert.throws(() => make({ ...world, Old: { is: 'off', calls: ['GET gone.test/x'] } }), /GET gone\.test\/x is not a declared call/);
});

test('a served backend: its operations start by themselves, `settle` waits for them, and what arrived is a fact', async () => {
  const env = { moving: true, calls: [], busy: () => env.moving, received: () => env.calls, undeclared: () => ['GET nobody.test/x'], close: async () => {}, unmetFaults: () => [], fail() {} };
  const backend = createBackendLab({ product: 'served', declaration, operations: ['checkout'], served: true, settleDeadlineMs: 1000 });
  backend.state('up', {}, async () => { setTimeout(() => { env.calls.push({ call: 'GET nobody.test/x', answer: 'unanswered' }); env.moving = false; }, 60); return env; });
  const client = await connect({ backend });
  const m = client.manifest ?? (await client.describe());
  assert.ok(!('queue' in m.facts) && !('deliver' in m.actions) && !m.capabilities.includes('advance'));
  await client.enter('up'); // a call nobody answers does not fail the step: a person's click may have made it
  await client.fire('settle');
  assert.deepEqual(await client.read('calls.received'), [{ call: 'GET nobody.test/x', answer: 'unanswered' }]);
  env.moving = true;
  await assert.rejects(client.fire('settle'), /unsettled|settle/);
});

test('what an action says of itself must exist: the calls declared, the setting a fact', () => {
  const make = (about) => createBackendLab({ product: 'x', declaration, operations: ['checkout'] }).state('s', {}, () => ({})).action('mood', {}, () => {}, about).lab.manifest();
  assert.throws(() => make({ calls: ['POST nowhere.test/x'] }), /mood: POST nowhere\.test\/x is not a declared call/);
  assert.throws(() => make({ setting: 'nowhere' }), /actions\.mood\.setting: wants a declared fact, got "nowhere"/);
  assert.equal(make({ setting: 'faults.unmet' }).actions.mood.setting, 'faults.unmet');
});
