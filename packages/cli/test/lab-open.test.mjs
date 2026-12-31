// The lab's page replays a saved flow one step at a time, over `act`. Each step is judged by the judge `lab check` uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { oneList, serveLab, whyNotFramed } from '../src/commands/lab/open.mjs';
import { LabClient } from '../../lab/src/index.mjs';
import { spawnChannel } from '../../lab/src/node.mjs';

const GAME = fileURLToPath(new URL('../../lab/test/fixtures/game.mjs', import.meta.url));
const enter = { state: 'warp', params: { map: 5, x: 3, y: 4 } };
const down = { fire: { action: 'press', params: { button: 'DOWN' } } };
const at = (x, y) => ({ expect: { 'player.position': { x, y } } });
const flows = {
  held: { enter, steps: [{ ...down, ...at(3, 5) }, { ...down, ...at(3, 6) }] },
  wrong: { enter, steps: [{ ...down, ...at(9, 9) }] },
  refused: { enter: { state: 'warp', params: { map: 9, x: 1 } }, steps: [at(1, 0)] },
  stale: { enter, steps: [{ fire: { action: 'gone' } }] },
};

test('a flow is replayed step by step, and each one says whether it held', async (t) => {
  const lab = await serveLab({ flows, open: async () => new LabClient(spawnChannel(process.execPath, [GAME])) });
  t.after(() => lab.close());
  const secret = (await (await fetch(lab.url)).text()).match(/"secret":"([^"]+)"/)[1];
  const ask = async (what, body) => (await fetch(lab.url + what, { method: body ? 'POST' : 'GET', headers: { 'x-motu-lab': secret }, body: body && JSON.stringify(body) })).json();
  const where = async () => (await ask('view')).facts['player.position'].value;

  for (const [n, y] of [[0, 4], [1, 5], [2, 6]]) {
    assert.deepEqual(await ask('act', { flow: 'held', at: n }), { held: true });
    assert.deepEqual(await where(), { x: 3, y }, 'one step was played, not the rest');
  }
  assert.match((await ask('act', { flow: 'held', at: 3 })).error, /has no step 3/);

  assert.deepEqual(await ask('act', { flow: 'wrong', at: 0 }), { held: true });
  assert.match((await ask('act', { flow: 'wrong', at: 1 })).error, /did not hold: player\.position is \{"x":3,"y":5\}, expected \{"x":9,"y":9\}/);
  assert.match((await ask('act', { flow: 'refused', at: 0 })).error, /did not hold: the product refused: .*no map 9/);
  assert.match((await ask('act', { flow: 'stale', at: 0 })).error, /does not match what the product declares: .*gone/);
  assert.match((await ask('act', { flow: 'none', at: 0 })).error, /no flow is named/);

  assert.deepEqual(await ask('act', { play: 'held' }), { played: 'held', why: [] }, 'the page of an older lagoon host still replays');
});

test('whether a product\'s screen may be shown in the page is read from its own headers', async (t) => {
  let headers = {};
  const site = createServer((_req, res) => { res.writeHead(_req.url === '/moved' ? 302 : 200, _req.url === '/moved' ? { location: '/' } : headers); res.end('hello'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  t.after(() => { site.close(); site.closeAllConnections(); });
  const url = `http://127.0.0.1:${site.address().port}/`, from = 'http://127.0.0.1:4712';
  const why = (h) => { headers = h; return whyNotFramed(url, from); };
  assert.equal(await why({}), null);
  assert.match(await why({ 'x-frame-options': 'DENY' }), /X-Frame-Options: DENY/);
  assert.match(await why({ 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" }), /frame-ancestors 'none'/);
  assert.match(await why({ 'content-security-policy': "frame-ancestors 'self'" }), /refuses/, 'another port is another origin');
  assert.equal(await why({ 'content-security-policy': "frame-ancestors 'self' http://127.0.0.1:*", 'x-frame-options': 'DENY' }), null, 'the policy decides over the older header');
  assert.match(await whyNotFramed('https://example.com/', from), /only an address of this computer/);
  assert.match(await whyNotFramed('http://localhost.example.com/', from), /only an address of this computer/);
  headers = { 'x-frame-options': 'DENY' };
  assert.match(await whyNotFramed(url.replace('127.0.0.1', 'client-2.localhost'), from), /X-Frame-Options/, 'a client under its own name is asked too');
  assert.match(await whyNotFramed(url + 'moved', from), /X-Frame-Options/, 'what counts is where it leads');
});

test('several evidence files make one list, and no name stands for two flows', () => {
  const step = { enter, steps: [at(3, 4)] };
  assert.deepEqual(oneList([{ file: '/a.mjs', flows: { one: step } }, { file: '/b.mjs', flows: [{ name: 'two', ...step }] }]).map((f) => f.name), ['one', 'two']);
  assert.deepEqual(oneList([]), []);
  assert.throws(() => oneList([{ file: '/x/a.mjs', flows: { one: step } }, { file: '/x/b.mjs', flows: { one: step } }]), /two flows are named "one": in a\.mjs and in b\.mjs/);
});
