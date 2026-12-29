import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseType, check, mutants, readManifest, checkFlows, LabClient, createLab, Refuse, channelPair, runLabFlows, formatReport,
  matches, unknownMatchers, mutantOutcome, mutationVerdict, judgeExpect, checkHealth, plainManifest,
} from '../src/index.mjs';

// A FAKE GAME, shaped like PSDK where it matters: a warp only REQUESTS a transfer, which the loop
// applies two frames later — so `enter` must not answer until it has, or the next read sees the old map.
function game({ ignoreY = false, reset = true, advance = false, maps = [1, 2, 5, 6] } = {}) {
  const g = { map: 1, x: 0, y: 0, scene: 'Scene_Map', transfer: null, frame: 0, party: [] };
  const lab = createLab({ product: 'fake-game', frameDriven: true, frame: () => g.frame, settleDeadlineMs: 1000 });
  lab
    .state('warp', { map: 'int', x: 'int', y: 'int?' }, ({ map, x, y }, { settled }) => {
      if (!maps.includes(map)) throw new Refuse(`no map ${map}`, 'map');
      g.transfer = { map, x, y: ignoreY ? 0 : (y ?? 0), due: g.frame + 2 };
      settled(() => !g.transfer && g.map === map);
    })
    .state('party', { members: { list: { species: 'string', level: 'int' } } }, ({ members }) => { g.party = members; })
    .action('press', { button: ['UP', 'DOWN'] }, ({ button }) => { g.y += button === 'DOWN' ? 1 : -1; })
    .fact('map.id', 'int', () => g.map)
    .fact('player.position', { x: 'int', y: 'int' }, () => ({ x: g.x, y: g.y }))
    .fact('scene', 'string', () => g.scene)
    .fact('party.size', 'int', () => g.party.length);
  if (reset) lab.reset(() => { Object.assign(g, { map: 1, x: 0, y: 0, transfer: null, party: [] }); });
  if (advance) lab.advance((n) => { for (let i = 0; i < n; i++) tick(); });
  function tick() {
    g.frame++;
    if (g.transfer && g.frame >= g.transfer.due) { Object.assign(g, { map: g.transfer.map, x: g.transfer.x, y: g.transfer.y }); g.transfer = null; }
    lab.frame();
  }
  const loop = setInterval(tick, 5);
  loop.unref();
  return { lab, g, stop: () => { clearInterval(loop); lab.close(); } };
}

function connect(product) {
  const [motuEnd, productEnd] = channelPair();
  product.lab.serve(productEnd);
  return new LabClient(motuEnd, { timeoutMs: 2000 });
}

const WARP_FLOW = {
  'warp lands on the requested tile': {
    enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } },
    steps: [{ expect: { 'map.id': 5, 'player.position': { x: 10, y: 12 } } }],
  },
};

test('the type language: records, lists, optionals, enums — and nothing past them', () => {
  const party = parseType({ list: { species: 'string', level: 'int' } });
  assert.deepEqual(check(party, [{ species: 'pikachu', level: 5 }]), []);
  assert.match(check(party, [{ species: 'pikachu', level: 5.5 }])[0], /\[0\]\.level: wants an int/);
  assert.match(check(party, [{ species: 'pikachu', level: 5, shiny: true }])[0], /shiny: is not a field/);
  assert.deepEqual(check(parseType('int?'), null), []);
  assert.match(check(parseType(['A', 'B']), 'C')[0], /one of "A", "B"/);
  assert.throws(() => parseType('float'), /not a type/);
  assert.throws(() => parseType({ list: 'int', min: 'int' }), /ambiguous/);
  assert.deepEqual(check(parseType({ record: { list: 'int' } }), { list: 3 }), []);
});

test('json: any JSON value, mutated crude (and typed, for a scalar) as the web lagoon does', () => {
  const t = parseType({ record: { seed: 'json?', key: 'string' } });
  assert.deepEqual(check(t, { seed: { a: [1, { b: null }] }, key: 'k' }), []);
  // A present json: removed, and its crude mutant (null). An object has no typed mutant.
  assert.deepEqual(mutants(t, { seed: { a: 1 }, key: 'k' }).map((m) => m.label), ['seed removed', 'seed', 'key']);
  // An absent json becomes the sentinel — the web lagoon's crude mutant of a missing value.
  assert.deepEqual(mutants(t, { key: 'k' }).find((m) => m.label === 'seed').value.seed, '__motu_mutant__');
  // A scalar json: crude (null) and typed (another string), the typed one tied to its crude one.
  const s = mutants(parseType({ record: { term: 'json' } }), { term: 'staging' });
  assert.deepEqual(s.map((m) => [m.label, m.kind, m.value.term, m.of ?? null]), [['term', 'crude', null, null], ['term · typed', 'typed', '__motu_mutant__', 'term']]);
});

test('matchers: case-insensitive text, every clause must hold, and nothing rendered is not a match', () => {
  assert.equal(matches({ $contains: 'SHOWING only' }, 'Showing only states nobody has accepted.'), true);
  assert.equal(matches({ $contains: 'pressed', $notContains: 'All states pressed' }, 'Not yet accepted pressed'), true);
  assert.equal(matches({ $contains: 'pressed', $notContains: 'All states pressed' }, 'All states pressed'), false);
  // A list: every one (`$contains`), none (`$notContains`) — several lines of a screen in one step.
  assert.equal(matches({ $contains: ['Lisbon weekend', '4 PEOPLE'] }, 'Lisbon weekend\n4 people · €611.55 spent'), true);
  assert.equal(matches({ $contains: ['Lisbon weekend', 'Porto'] }, 'Lisbon weekend\n4 people'), false);
  assert.equal(matches({ $notContains: ['Porto', 'Madrid'] }, 'Lisbon weekend'), true);
  assert.equal(matches({ $notContains: ['Porto', 'Lisbon'] }, 'Lisbon weekend'), false);
  assert.equal(matches({ $notContains: 'x' }, null), false, 'an unmounted slot does not "not contain" anything');
  assert.equal(matches({ a: 1 }, { a: 1 }), true);
  assert.deepEqual(unknownMatchers({ $has: 'x' }), ['$has']);
});

test('a mutant that broke the product proves nothing; the typed one decides', () => {
  const held = mutantOutcome({ held: true });
  const killed = mutantOutcome({ held: false, mismatches: 1 });
  const crash = mutantOutcome({ held: false, crashed: 'TypeError: null.toLowerCase' });
  const emptiedByCrash = mutantOutcome({ held: false, crashed: 'TypeError', mismatches: 1 });
  const errored = mutantOutcome({ held: false, error: 'refused', mismatches: 0 });
  assert.equal(killed.kind, 'killed');
  assert.equal(crash.kind, 'broke');
  assert.equal(emptiedByCrash.kind, 'broke', 'a crash that empties a slot is a mismatch too — and still not a kill');
  assert.equal(errored.kind, 'broke');
  assert.deepEqual(mutationVerdict(held), { verdict: 'constant', via: 'crude' });
  assert.deepEqual(mutationVerdict(killed), { verdict: 'killed' });
  assert.deepEqual(mutationVerdict(crash, killed), { verdict: 'killed' });
  assert.equal(mutationVerdict(crash, held).verdict, 'constant');
  assert.deepEqual(mutationVerdict(crash, crash), { verdict: 'unproven', why: 'TypeError: null.toLowerCase', typedBroke: true });
  assert.deepEqual(mutationVerdict(crash), { verdict: 'unproven', why: 'TypeError: null.toLowerCase', typedBroke: false });
});

test('judgeExpect settles phase by phase, each with its own budget', async () => {
  let reads = 0;
  const { mismatches } = await judgeExpect({
    readFacts: async (names) => { reads++; return Object.fromEntries(names.map((n) => [n, n === 'late' ? (reads > 3 ? 'now' : null) : 'x'])); },
    phases: [{ a: 'x' }, { late: { $contains: 'NOW' } }],
    budgetMs: 1000,
    pollMs: 5,
  });
  assert.deepEqual(mismatches, []);
  const failing = await judgeExpect({ readFacts: async () => ({ a: 'y' }), phases: [{ a: 'x' }], budgetMs: 30, pollMs: 5 });
  assert.deepEqual(failing.mismatches, [{ fact: 'a', expected: 'x', actual: 'y' }]);
});

test('matchers in evidence are checked against the fact they read', async () => {
  const p = game();
  const client = connect(p);
  const manifest = await client.describe();
  const findings = checkFlows({
    f: { enter: { state: 'warp', params: { map: 5, x: 1 } }, steps: [{ expect: { 'map.id': { $contains: '5' }, scene: { $has: 'x' } } }] },
  }, manifest);
  const text = findings.map((x) => x.message).join('\n');
  assert.match(text, /a text matcher on "map\.id", which is int/);
  assert.match(text, /\$has is not a matcher/);
  client.close();
  p.stop();
});

test('one mutant per leaf, each still well-typed', () => {
  const t = parseType({ record: { map: 'int', y: 'int?', members: { list: { level: 'int' } } } });
  const ms = mutants(t, { map: 5, y: 3, members: [{ level: 7 }] });
  const labels = ms.map((m) => m.label);
  assert.deepEqual(labels, ['map', 'y removed', 'y', 'members shorter', 'members.0.level']);
  for (const m of ms) assert.deepEqual(check(t, m.value), [], `${m.label} is ill-typed: ${JSON.stringify(m.value)}`);
  assert.equal(ms[0].value.map, 6);
  assert.equal('y' in ms[1].value, false, 'a present optional has a mutant where it is absent');
  assert.deepEqual(ms[3].value.members, []);
});

test('a manifest lists every problem at once', () => {
  assert.throws(
    () => readManifest({ protocol: 1, product: 'x', states: { warp: { params: { map: 'float' } } }, facts: { f: {} }, capabilities: ['rewind'] }),
    (e) => e.problems.length === 3,
  );
});

test('evidence is checked against the manifest before anything runs', async () => {
  const p = game();
  const client = connect(p);
  const manifest = await client.describe();
  const findings = checkFlows({
    unknown: { enter: { state: 'battle', params: {} }, steps: [{ expect: { scene: 'Battle' } }] },
    typed: { enter: { state: 'warp', params: { map: '5', x: 1 } }, steps: [{ expect: { 'map.id': 'five' } }] },
    silent: { enter: { state: 'warp', params: { map: 5, x: 1 } }, steps: [{ fire: { action: 'press', params: { button: 'DOWN' } } }] },
  }, manifest);
  const by = (flow) => findings.filter((f) => f.flow === flow).map((f) => f.message).join('\n');
  assert.match(by('unknown'), /enters "battle", which the product does not declare \(states: warp, party\)/);
  assert.match(by('typed'), /enter\.params\.map: wants an int/);
  assert.match(by('typed'), /expect\["map\.id"\]: wants an int/);
  assert.match(by('silent'), /no step expects anything/);
  client.close();
  p.stop();
});

test('enter answers only once the state has settled', async () => {
  const p = game();
  const client = connect(p);
  await client.describe();
  await client.enter('warp', { map: 2, x: 4 });
  assert.equal(await client.read('map.id'), 2, 'the read right after enter sees the new map, not the old one');
  client.close();
  p.stop();
});

test('a flow that holds, and every mutant of it fails', async () => {
  const p = game();
  const report = await runLabFlows({ open: async () => connect(p), flows: WARP_FLOW });
  assert.equal(report.exit, 0, formatReport(report));
  const [f] = report.flows;
  assert.equal(f.status, 'held');
  assert.equal(f.mutation.status, 'held');
  assert.deepEqual(f.mutation.killed.sort(), ['enter.map', 'enter.x', 'enter.y', 'enter.y removed'].sort());
  assert.deepEqual(f.mutation.unproven, []);
  p.stop();
});

test('a refused mutant broke the product: unproven, reported apart from a kill', async () => {
  const p = game({ maps: [1, 5] }); // map 6 (the mutant of 5) does not exist
  const report = await runLabFlows({ open: async () => connect(p), flows: WARP_FLOW });
  const mu = report.flows[0].mutation;
  assert.deepEqual(mu.unproven.map((u) => u.label), ['enter.map']);
  assert.match(mu.unproven[0].why, /no map 6/);
  assert.deepEqual(mu.killed.sort(), ['enter.x', 'enter.y', 'enter.y removed']);
  assert.equal(report.exit, 0);
  p.stop();
});

test('an assertion that depends on no param is a constant — exit 1', async () => {
  const p = game();
  const report = await runLabFlows({
    open: async () => connect(p),
    flows: { 'warp shows the map scene': { enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } }, steps: [{ expect: { scene: 'Scene_Map' } }] } },
  });
  assert.equal(report.flows[0].status, 'held');
  assert.equal(report.flows[0].mutation.status, 'constant');
  assert.equal(report.exit, 1);
  assert.match(formatReport(report), /asserts a constant/);
  p.stop();
});

test('a declared param the product ignores is named', async () => {
  const p = game({ ignoreY: true });
  const report = await runLabFlows({
    open: async () => connect(p),
    flows: { 'warp, y unchecked': { enter: { state: 'warp', params: { map: 5, x: 10, y: 0 } }, steps: [{ expect: { 'map.id': 5, 'player.position': { x: 10, y: 0 } } }] } },
  });
  const mu = report.flows[0].mutation;
  assert.equal(mu.status, 'partial');
  assert.ok(mu.survived.includes('enter.y'), JSON.stringify(mu));
  assert.match(formatReport(report), /nothing checks enter\.y/);
  p.stop();
});

test('a fact that contradicts the evidence fails the flow, naming what was read', async () => {
  const p = game();
  const report = await runLabFlows({
    open: async () => connect(p),
    budgetMs: 200,
    flows: { wrong: { enter: { state: 'warp', params: { map: 5, x: 10 } }, steps: [{ expect: { 'map.id': 2 } }] } },
  });
  assert.equal(report.exit, 1);
  assert.match(formatReport(report), /map\.id is 5, expected 2/);
  p.stop();
});

test('actions, list params, and fire mutants', async () => {
  const p = game();
  const report = await runLabFlows({
    open: async () => connect(p),
    flows: {
      'down moves the player one tile': {
        enter: { state: 'warp', params: { map: 2, x: 3, y: 3 } },
        steps: [{ fire: { action: 'press', params: { button: 'DOWN' } }, expect: { 'player.position': { x: 3, y: 4 } } }],
      },
      'a party of two': {
        enter: { state: 'party', params: { members: [{ species: 'a', level: 1 }, { species: 'b', level: 2 }] } },
        steps: [{ expect: { 'party.size': 2 } }],
      },
    },
  });
  const [move, party] = report.flows;
  assert.ok(move.mutation.killed.includes('step 1.press.button'), JSON.stringify(move.mutation));
  // Only the list's length is asserted, so its members' fields survive — named, not hidden.
  assert.deepEqual(party.mutation.killed, ['enter.members shorter']);
  assert.equal(party.mutation.status, 'partial');
  p.stop();
});

test('no reset and not restartable: the second run could not run — exit 2, never a failure', async () => {
  const p = game({ reset: false });
  const report = await runLabFlows({ open: async () => connect(p), flows: WARP_FLOW });
  p.stop();
  assert.equal(report.flows[0].status, 'held', 'the first run starts from the product as launched');
  assert.equal(report.flows[0].mutation.status, 'could-not-run');
  assert.equal(report.exit, 2);
});

test('no reset, but a fresh product per run: everything runs', async () => {
  const started = [];
  const report = await runLabFlows({
    restartable: true,
    open: async () => { const p = game({ reset: false }); started.push(p); return connect(p); },
    flows: WARP_FLOW,
  });
  for (const p of started) p.stop();
  assert.equal(report.exit, 0, formatReport(report));
  assert.equal(started.length, 5, 'one product for the real run and one per mutant (map, x, y, y removed)');
});

test('advancing needs the capability; without it the flow could not run', async () => {
  const flows = { tick: { enter: { state: 'warp', params: { map: 5, x: 1 } }, steps: [{ advance: 3, expect: { 'map.id': 5 } }] } };
  const without = game();
  const r1 = await runLabFlows({ open: async () => connect(without), flows, mutate: false });
  without.stop();
  assert.equal(r1.exit, 2);
  assert.match(r1.flows[0].error, /no `advance` capability/);
  const withIt = game({ advance: true });
  const r2 = await runLabFlows({ open: async () => connect(withIt), flows, mutate: false });
  withIt.stop();
  assert.equal(r2.exit, 0, formatReport(r2));
});

test('a wire that gives out is could-not-run, not a failure', async () => {
  const p = game();
  const report = await runLabFlows({
    open: async () => { const c = connect(p); await c.describe(); p.stop(); return c; }, // the product stops answering
    flows: WARP_FLOW,
    mutate: false,
  });
  assert.equal(report.exit, 2, formatReport(report));
  assert.equal(report.flows[0].status, 'could-not-run');
});

test('a product can register its vocabulary on describe, and answer an open family of facts', async () => {
  let loaded = ['a'];
  const lab = createLab({
    product: 'open',
    onDescribe: () => { for (const n of loaded) lab.fact(`slot.${n}`, 'string', () => n.toUpperCase()); },
    resolveFact: (name) => (name.startsWith('render.') ? { type: 'string?', read: () => name.slice(7) } : null),
  }).state('any', {}, () => {});
  const [motuEnd, productEnd] = channelPair();
  lab.serve(productEnd);
  const client = new LabClient(motuEnd);
  loaded = ['a', 'b'];
  const manifest = await client.describe();
  assert.deepEqual(Object.keys(manifest.facts), ['slot.a', 'slot.b']);
  assert.equal(await client.read('render.hero'), 'hero');
  await assert.rejects(client.read('nope'), /no fact "nope"/);
  client.close();
  lab.close();
});

test('pushed facts carry the frame when the product declares `frames`', async () => {
  const p = game();
  const client = connect(p);
  const manifest = await client.describe();
  assert.ok(manifest.capabilities.includes('frames'));
  const seen = [];
  client.onEvent((e) => seen.push(e));
  await client.subscribe('map.id');
  await client.enter('warp', { map: 5, x: 0 });
  await new Promise((r) => setTimeout(r, 30));
  const push = seen.find((e) => e.fact === 'map.id' && e.value === 5);
  assert.ok(push, JSON.stringify(seen));
  assert.equal(typeof push.at, 'number');
  client.close();
  p.stop();
});

test('an action settles like a state, and a refusal found while settling is a refusal', async () => {
  const g = { frame: 0, y: 0, walking: null, wall: 3 };
  const lab = createLab({ product: 'walker', frameDriven: true, frame: () => g.frame, settleDeadlineMs: 1000 });
  lab
    .action('step', {}, (_, { settled }) => {
      g.walking = g.frame + 3; // a step takes frames, as in a game
      settled(() => {
        if (g.y >= g.wall) throw new Refuse('a wall is in the way');
        return g.walking === null;
      });
    })
    .fact('y', 'int', () => g.y);
  const loop = setInterval(() => {
    g.frame++;
    if (g.walking !== null && g.frame >= g.walking) { g.y = Math.min(g.y + 1, g.wall); g.walking = null; }
    lab.frame();
  }, 5);
  loop.unref();
  const [motuEnd, productEnd] = channelPair();
  lab.serve(productEnd);
  const client = new LabClient(motuEnd, { timeoutMs: 2000 });
  await client.fire('step');
  assert.equal(await client.read('y'), 1, 'the read right after fire sees the step landed');
  g.y = 3;
  await assert.rejects(client.fire('step'), (e) => e.code === 'refused' && /wall/.test(e.message));
  client.close();
  clearInterval(loop);
  lab.close();
});

test('an optional left out and given a value is flagged, and its refusals are counted, not listed', () => {
  const ms = mutants(parseType({ text: 'string', role: 'string?' }), { text: 'Save' });
  assert.deepEqual(ms.map((m) => [m.label, m.added ?? false]), [['text', false], ['role', true]]);
  const text = formatReport({ exit: 0, static: [], flows: [{ name: 'f', status: 'held', steps: [], mutation: { status: 'held', killed: ['step 1.tap.text'], survived: [],
    unproven: [{ label: 'step 1.tap.role', why: 'the product refused: no clickable "Save" role µ', added: true }, { label: 'step 1.tap.text', why: 'the product refused: no node' }] } }] });
  assert.match(text, /broke the product \(proves nothing either way\): step 1\.tap\.text — the product refused: no node\n/);
  assert.match(text, /1 optional param\(s\) left out, given a value: refused, as a filter would be/);
  assert.doesNotMatch(text, /tap\.role/);
});

// ── several clients, and products motu did not start ──

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
function watched() {
  let n = 0;
  const lab = createLab({ product: 'counter', pollMs: 2 })
    .state('s', {}, () => {}).action('inc', {}, () => { n++; }).reset(() => { n = 0; })
    .fact('n', 'int', () => n).fact('later', 'int', async () => n);
  const join = () => {
    const [motuEnd, productEnd] = channelPair();
    lab.serve(productEnd);
    const client = new LabClient(motuEnd, { timeoutMs: 2000 });
    const got = [];
    client.onEvent((e) => got.push([e.fact, e.value]));
    return { client, got };
  };
  return { lab, join, set: (v) => { n = v; }, get: () => n };
}

test('a watched async fact pushes what it resolves to, and only when it moved', async () => {
  const { lab, join } = watched();
  const { client, got } = join();
  await client.subscribe('later');
  await sleepMs(40);
  assert.deepEqual(got, []);
  await client.fire('inc');
  await sleepMs(40);
  assert.deepEqual(got, [['later', 1]]);
  lab.close();
});

test('each client watches for itself: one letting go does not silence the other', async () => {
  const { lab, join } = watched();
  const [a, b] = [join(), join()];
  await a.client.subscribe('n');
  await a.client.fire('inc');
  await sleepMs(40);
  assert.deepEqual([a.got, b.got], [[['n', 1]], []]);
  await b.client.subscribe('n');
  await b.client.unsubscribe('n');
  await a.client.fire('inc');
  await sleepMs(40);
  assert.deepEqual([a.got, b.got], [[['n', 1], ['n', 2]], []]);
  lab.close();
});

test('a client gone while its request runs does not take the product down', async () => {
  const lab = createLab({ product: 'slow' }).action('slow', {}, () => sleepMs(30));
  const lines = [];
  let gone;
  lab.serve({ send() { throw new Error('channel closed'); }, onLine: (cb) => lines.push(cb), onClose: (cb) => { gone = cb; } });
  lines[0](JSON.stringify({ id: 1, verb: 'fire', action: 'slow' }));
  gone();
  await sleepMs(60); // an unhandled rejection here would fail the run
  lab.close();
});

test('a product already used is reset before the first flow too, unless it was put where the flow starts', async () => {
  const flows = { f: { enter: { state: 's' }, steps: [{ expect: { n: 0 } }] } };
  const product = watched();
  const run = (opts) => { product.set(2); return runLabFlows({ open: () => product.join().client, flows, mutate: false, budgetMs: 20, ...opts }); };
  assert.equal((await run()).exit, 0);
  assert.equal((await run({ fresh: true })).exit, 1);
  assert.equal(product.get(), 2, 'nothing reset it');
  product.lab.close();
});

// ── the product's own addresses, and what is real around it ──

const { createServer } = await import('node:http');
async function site() {
  const s = { status: 200, asked: 0 };
  const server = createServer((_q, a) => { s.asked++; a.writeHead(s.status, { location: '/login' }); a.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${server.address().port}/`;
  s.stop = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  return s;
}
const served = (endpoints, onEnter = () => {}) => {
  const lab = createLab({ product: 'served', endpoints }).state('s', { n: 'int' }, onEnter).reset(() => {}).fact('n', 'int', () => 1);
  return () => { const [motuEnd, productEnd] = channelPair(); lab.serve(productEnd); return new LabClient(motuEnd, { timeoutMs: 2000 }); };
};
const N = (n) => ({ f: { enter: { state: 's', params: { n: 1 } }, steps: [{ expect: { n } }] } });

test('health: an answer is up, a redirect included; an error or silence is not', async () => {
  const s = await site();
  const m = { endpoints: { site: { url: s.url } } };
  assert.deepEqual(await checkHealth(m), [{ name: 'site', url: s.url, ok: true }]);
  s.status = 302;
  assert.equal((await checkHealth(m))[0].ok, true);
  s.status = 503;
  assert.match((await checkHealth(m))[0].why, /answered 503/);
  await s.stop();
  assert.match((await checkHealth(m))[0].why, /ECONNREFUSED/);
  assert.deepEqual(await checkHealth({}), []);
});

test('health: each question has a connection of its own, so a product that restarted is not called down', async () => {
  const { createServer } = await import('node:http');
  let sockets = 0;
  const server = createServer((_req, res) => res.end('up')).on('connection', () => sockets++);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const m = { endpoints: { site: { url: `http://127.0.0.1:${server.address().port}` } } };
  for (let i = 0; i < 3; i++) assert.equal((await checkHealth(m))[0].ok, true);
  assert.equal(sockets, 3);
  await new Promise((r) => server.close(r));
});

test('a dead site is could-not-run, before a flow or during it, and a wrong fact on a live one still fails', async () => {
  const s = await site();
  const run = (n, onEnter) => runLabFlows({ open: served({ site: s.url }, onEnter), flows: N(n), mutate: false, budgetMs: 20 });
  assert.equal((await run(1)).exit, 0);
  assert.equal((await run(2)).exit, 1);
  const during = await run(2, () => s.stop());
  assert.deepEqual([during.exit, during.flows[0].status], [2, 'could-not-run']);
  assert.match(during.flows[0].error, /during the flow, the product stopped answering — not answering: site/);
  const before = await run(1);
  assert.equal(before.exit, 2, 'every fact would have held: the lab alone answered');
});

test('the manifest carries addresses and what is real, and refuses what it cannot mean', () => {
  const raw = (extra) => ({ protocol: 1, product: 'x', states: { s: {} }, ...extra });
  const m = readManifest(raw({ endpoints: { site: 'http://127.0.0.1:3001', api: { url: 'http://127.0.0.1:8000', health: 'http://127.0.0.1:8000/health' } }, world: { Mail: { is: 'mocked', note: 'kept in memory' }, Database: { is: 'replaced' } } }));
  assert.deepEqual(m.endpoints.site, { url: 'http://127.0.0.1:3001' });
  assert.deepEqual(readManifest(plainManifest(m)), m);
  assert.equal('world' in readManifest(raw()), false);
  assert.throws(() => readManifest(raw({ endpoints: { site: 'file:///etc/passwd', api: {} }, world: { Mail: { is: 'fake' } } })),
    (e) => e.problems.length === 3 && /world\.Mail\.is: wants one of real, replaced, mocked, off/.test(e.message));
});
