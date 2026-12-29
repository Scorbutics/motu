// A TETHERED LAGOON reaches a program on somebody's computer: who may, how, and until when.
// The machine's side is the real command's (`openTether`), over real sockets.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createLagoonHost } from '../src/server.mjs';
import { digest } from '../src/access.mjs';
import { openTether } from '../../cli/src/commands/lagoon-tether.mjs';

const hex = (s) => digest(s).toString('hex');
const dir = mkdtempSync(resolve(tmpdir(), 'motu-tether-'));
writeFileSync(resolve(dir, 'access.json'), JSON.stringify({ repos: {
  'acme/secret': { visibility: 'private', readHash: hex('READ'), controlHash: hex('CONTROL') },
  'acme/open': { controlHash: hex('CONTROL') },
} }));
const HOLD = 150;
const { server, tethers } = createLagoonHost({ dir, token: 'ADMIN', tetherTimes: { holdMs: HOLD, dialMs: 1000 } });

// The renderer on the machine: joins a socket on its path, and has an answer it keeps for that machine.
const seen = [];
const renderer = createServer((req, res) => { seen.push({ url: req.url, plain: true }); res.end('PRIVATE'); });
renderer.on('upgrade', (req, socket) => {
  seen.push({ url: req.url, headers: req.headers });
  socket.on('error', () => {});
  if (req.url.includes('refuse')) return socket.write('HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n') && renderer.emit('connection', socket);
  socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  socket.on('data', (d) => socket.write(`echo:${d}`));
});
let B, port, host;
before(async () => {
  await Promise.all([server, renderer].map((s) => new Promise((r) => s.listen(0, '127.0.0.1', r))));
  host = `127.0.0.1:${server.address().port}`; B = `http://${host}`; port = renderer.address().port;
  for (const repo of ['acme/secret', 'acme/open'])
    await fetch(`${B}/api/publish?repo=${repo}&slug=all&title=T`, { method: 'POST', body: '<h1>APP</h1>', headers: { authorization: 'Bearer ADMIN' } });
});
after(() => { tethers.close(); server.close(); renderer.close(); server.closeAllConnections(); renderer.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });

const tether = (o = {}) => openTether({ base: B, token: 'ADMIN', repo: 'acme/secret', slug: 'all', minutes: 5, port, machine: 'bench', ...o });
const READ = 'motu_read=READ';
const DRIVE = `${READ}; motu_control=CONTROL`;
const page = (cookie, path = '/acme/secret/tethered/all') => fetch(`${B}${path}`, { redirect: 'manual', headers: { cookie, 'x-forwarded-for': '1.2.3.4' } });
/** A viewer's socket, by hand: what it is answered, and a way to say something on it. */
function ws(cookie, { path = '/acme/secret/tethered/all/__motu_renderer?app=x', origin = `http://${host}`, extra = '' } = {}) {
  return new Promise((done) => {
    const s = connect(server.address().port, '127.0.0.1');
    let text = '';
    s.on('error', () => {});
    s.on('data', (d) => { text += d; if (text.includes('\r\n\r\n')) done(out); });
    s.on('close', () => done(out));
    const out = { get status() { return Number(text.slice(9, 12)); }, get text() { return text; }, socket: s, closed: new Promise((r) => s.on('close', r)) };
    s.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nX-Forwarded-For: 1.2.3.4\r\n${origin ? `Origin: ${origin}\r\n` : ''}Cookie: ${cookie}\r\nAuthorization: Basic abc\r\n${extra}\r\n`);
  });
}
const until = async (f) => { for (let i = 0; i < 200; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('never happened'); };
const gone = async (t) => { t.close(); await t.closed; await until(() => !tethers.get('acme/secret', 'all')); };

test('without a machine it is offline, and says where the sealed one is', async () => {
  const r = await page(DRIVE);
  assert.equal(r.status, 503);
  assert.match(await r.text(), /\/acme\/secret\/latest\/all/);
  assert.equal((await ws(`${DRIVE}; motu_driver=a`)).status, 404);
});

test('only the host\'s token tethers, only a private repo, only what is published, once', async () => {
  await assert.rejects(tether({ token: 'nope' }), /token/);
  await assert.rejects(tether({ token: null }), /token/);
  await assert.rejects(tether({ repo: 'acme/open' }), /public/);
  await assert.rejects(tether({ slug: 'nothing' }), /publish it first/);
  await assert.rejects(tether({ minutes: 100000 }), /minutes/);
  const t = await tether();
  await assert.rejects(tether(), /already/);
  await gone(t);
});

test('reading a lagoon does not drive it; the control link does, and the sealed page stays sealed', async () => {
  const t = await tether();
  assert.equal((await page('')).status, 404, 'a stranger learns nothing');
  assert.equal((await page(READ)).status, 403);
  assert.equal((await ws(`${READ}; motu_driver=a`)).status, 403);
  assert.equal((await ws(`motu_control=CONTROL; motu_driver=a`)).status, 404, 'controlling does not read');
  const link = await page(READ, '/acme/secret/tethered/all?c=CONTROL&screen=home');
  assert.equal(link.status, 302);
  assert.equal(link.headers.get('location'), '/acme/secret/tethered/all?screen=home');
  assert.match(link.headers.get('set-cookie'), /motu_control=CONTROL; Path=\/acme\/secret\/tethered\/; HttpOnly; SameSite=Lax/);
  const shell = await page(DRIVE);
  assert.equal(shell.status, 200);
  assert.match(await shell.text(), /Tethered: this app is running on bench/);
  const driver = /motu_driver=(\w+)/.exec(shell.headers.get('set-cookie'))[0];
  const frame = await (await page(`${DRIVE}; ${driver}`, '/acme/secret/tethered/all/__motu_frame')).text();
  assert.match(frame, /__MOTU_TETHERED__="\/acme\/secret\/tethered\/all\/__motu_renderer"/);
  assert.doesNotMatch(await (await page(DRIVE, '/acme/secret/latest/all/__motu_frame')).text(), /__MOTU_TETHERED__/);
  assert.equal((await page(DRIVE, '/acme/open/tethered/all')).status, 404);
  await gone(t);
});

test('a viewer\'s socket reaches the renderer\'s path, without their secrets, and nothing else on the machine', async () => {
  const t = await tether();
  const me = `${DRIVE}; motu_driver=me`;
  const v = await ws(me);
  assert.equal(v.status, 101);
  v.socket.write('hello');
  await until(() => v.text.includes('echo:hello'));
  const asked = seen.at(-1);
  assert.equal(asked.url, '/__motu_renderer?app=x');
  assert.equal(asked.headers.cookie, undefined);
  assert.equal(asked.headers.authorization, undefined);
  for (const origin of ['https://evil.example', null]) assert.equal((await ws(me, { origin })).status, 403);
  // Refused upstream: what the viewer had already written must not become a request on that connection.
  const refused = await ws(me, { path: '/acme/secret/tethered/all/__motu_renderer?refuse', extra: '\r\nGET /__hub HTTP/1.1\r\nHost: 127.0.0.1\r\n' });
  assert.equal(refused.status, 502);
  refused.socket.write('GET /__hub HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
  await refused.closed;
  assert.ok(!seen.some((r) => r.plain), 'no plain request reached the machine');
  await gone(t);
  await v.closed;
});

test('one browser drives at a time; the next gets it once the first has left', async () => {
  const t = await tether();
  const a = await ws(`${DRIVE}; motu_driver=a`);
  assert.equal(a.status, 101);
  assert.equal((await ws(`${DRIVE}; motu_driver=b`)).status, 409);
  assert.equal((await page(`${DRIVE}; motu_driver=b`)).status, 409);
  assert.equal((await ws(`${DRIVE}; motu_driver=a`)).status, 101, 'a second socket of the same browser');
  await gone(t);
  await a.closed;
  const again = await tether();
  const c = await ws(`${DRIVE}; motu_driver=a`);
  c.socket.destroy();
  await c.closed;
  await until(async () => (await page(`${DRIVE}; motu_driver=b`)).status === 200);
  await gone(again);
});

test('the list marks what is sealed by what its page says, and a tethered one while its machine is there', async () => {
  const publish = (repo, slug, body) => fetch(`${B}/api/publish?repo=${repo}&slug=${slug}&title=${slug}`, { method: 'POST', body, headers: { authorization: 'Bearer ADMIN' } });
  await publish('acme/open', 'shut', '<script>window.__MOTU_SEALED__=true</script><h1>APP</h1>');
  const row = (html, repo, slug, tethered = false) => html.match(/<button class="member".*?<\/button>/gs).find((b) => b.includes(`data-repo="${repo}"`) && b.includes(`data-slug="${slug}"`) && b.includes('data-open') === tethered);
  const list = async (cookie) => (await page(cookie, '/acme/open/latest/all')).text();
  let html = await list(READ);
  assert.match(row(html, 'acme/open', 'shut'), /aria-label="Sealed"/);
  assert.doesNotMatch(row(html, 'acme/open', 'all'), /Sealed/, 'published before pages said it');
  assert.equal(row(html, 'acme/secret', 'all', true), undefined);

  const t = await tether({ machine: '<b>bench</b>' });
  html = await list(READ);
  const tied = row(html, 'acme/secret', 'all', true);
  assert.match(tied, /data-open="\/acme\/secret\/tethered\/all"/);
  assert.match(tied, /Tethered to &lt;b&gt;bench&lt;\/b&gt;.*5 min left/s);
  assert.ok(html.indexOf(tied) < html.indexOf(row(html, 'acme/secret', 'all')), 'first in its project');
  assert.match(html, />3 lagoons</, 'not counted as one more');
  assert.doesNotMatch(await list(''), /bench|acme\/secret/, 'a stranger to the repo sees neither');
  assert.match(await (await page(DRIVE)).text(), /<button class="member" data-tethered data-i="0"/);
  await gone(t);
  assert.equal(row(await list(READ), 'acme/secret', 'all', true), undefined);
});

test('a lab\'s page: its two requests reach the lab for the one who controls it, and nothing else does', async () => {
  const { serveLab } = await import('../../cli/src/commands/lab/open.mjs');
  const { LabClient } = await import('../../lab/src/index.mjs');
  const { spawnChannel } = await import('../../lab/src/node.mjs');
  const game = new URL('../../lab/test/fixtures/game.mjs', import.meta.url).pathname;
  const lab = await serveLab({ open: async () => new LabClient(spawnChannel(process.execPath, [game])) });
  const t = await tether({ slug: 'game', lab: true, attach: lab.attach, port: null });
  const at = '/acme/secret/tethered/game';
  const ask = async (what, cookie, { body, headers = { 'x-motu-lab': 'tethered' } } = {}) => {
    const r = await fetch(`${B}${at}/__motu_lab/${what}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { cookie, 'x-forwarded-for': '1.2.3.4', ...headers } });
    return { status: r.status, ...(await r.json()) };
  };
  try {
    const shell = await page(DRIVE, at);
    assert.equal(shell.status, 200);
    assert.match(await shell.text(), /"at":"\/acme\/secret\/tethered\/game\/__motu_lab\/"/);
    assert.match(shell.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await page(READ, at)).status, 403);
    const me = `${DRIVE}; motu_driver=me`;
    const step = { verb: 'enter', name: 'warp', params: { map: 5, x: 3, y: 4 } };
    assert.equal((await ask('act', '', { body: step })).status, 404);
    assert.equal((await ask('act', `${READ}; motu_driver=me`, { body: step })).status, 403);
    assert.equal((await ask('act', me, { body: step, headers: {} })).status, 403, 'another site cannot send the header');
    assert.equal((await ask('act', me)).status, 404, 'an action is a POST');
    assert.equal((await ask('anything', me)).status, 404);
    assert.equal((await ask('constructor', me)).status, 404);
    assert.equal((await ws(me, { path: `${at}/__motu_renderer` })).status, 404, 'no socket of the viewer\'s goes through');
    assert.deepEqual(await ask('act', me, { body: step }), { status: 200, ok: true });
    const seen = await ask('view', me);
    assert.deepEqual(seen.facts['player.position'], { value: { x: 3, y: 4 } }, 'the refused ones did nothing, this one did');
    assert.equal((await ask('view', `${DRIVE}; motu_driver=other`)).status, 409);
    await Promise.all(Array.from({ length: 12 }, async () => assert.equal((await ask('view', me)).status, 200)));
    t.close(); await t.closed;
    await until(() => !tethers.get('acme/secret', 'game'));
    assert.equal((await ask('view', me)).status, 404);
    assert.equal((await page(DRIVE, at)).status, 503);
    assert.equal((await page(READ, at)).status, 404);
  } finally { t.close(); await lab.close(); }
});

test('the reload channel of a private repo is not a stranger\'s', async (c) => {
  const dev = createServer((_req, res) => res.end('dev'));
  c.after(() => { dev.close(); dev.closeAllConnections(); });
  const got = [];
  dev.on('upgrade', (req, s) => { got.push(req.headers); s.end('HTTP/1.1 101 Switching Protocols\r\n\r\n'); });
  await new Promise((r) => dev.listen(0, '127.0.0.1', r));
  const live = await fetch(`${B}/api/live?repo=acme/secret&slug=all`, { method: 'POST', body: JSON.stringify({ url: `http://127.0.0.1:${dev.address().port}` }), headers: { authorization: 'Bearer ADMIN' } });
  assert.equal(live.status, 200, await live.text());
  const path = '/acme/secret/latest/all/__motu_hmr';
  await ws('', { path });
  assert.deepEqual(got, []);
  await ws(READ, { path });
  assert.equal(got.length, 1);
  assert.equal(got[0].cookie, undefined, 'the reader\'s secret is not the dev server\'s');
});
