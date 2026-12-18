// The renderer hub: one port, each app's renderer started on its first connection, on a port it picks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startHub, hubAt, hubStart, hubStop, hubSnapshot, register, readRegistry, snapshotsOf } from '../src/lib/renderer-hub.mjs';

const FAKE = resolve(import.meta.dirname, 'fixtures/hub/fake-renderer.mjs');
const dir = mkdtempSync(join(tmpdir(), 'motu-hub-'));
/** A renderer script for app [id]: the fake, told which app it is. */
function script(id, extra = '') {
  const file = join(dir, `${id}.sh`);
  writeFileSync(file, `#!/usr/bin/env sh\n${extra}FAKE_APP=${id} exec "${process.execPath}" "${FAKE}" "$@"\n`);
  chmodSync(file, 0o755);
  return { id, script: file, aliases: [] };
}
const hubOf = (opts) => startHub({ port: 0, registry: join(dir, `none-${Math.random()}.json`), logDir: join(dir, 'logs'), ...opts });

/** Opens ws://127.0.0.1:<port><path>, says hello, resolves with the first message (or the failure). */
function ask(port, path, msg = { type: 'hello', seq: 1 }) {
  return new Promise((done) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    ws.onopen = () => ws.send(JSON.stringify(msg));
    ws.onmessage = (e) => { done(JSON.parse(String(e.data))); ws.close(); };
    ws.onerror = () => done({ failed: true });
  });
}

test('each connection reaches its own app\'s renderer, started on first use', async () => {
  const hub = hubOf({ apps: [script('com.example.a'), { ...script('com.example.b'), aliases: ['bee'] }] });
  const port = await hub.listening;
  try {
    assert.deepEqual(hub.status().map((a) => a.status), ['stopped', 'stopped'], 'nothing runs before it is asked for');
    const a = await ask(port, '/?app=com.example.a');
    const b = await ask(port, '/__motu_renderer?app=bee');
    assert.equal(a.app, 'com.example.a');
    assert.equal(b.app, 'com.example.b', 'an alias (a published slug) reaches its app');
    assert.notEqual(a.port, b.port, 'one renderer per app, each on its own port');
    assert.notEqual(a.port, port);
    const again = await ask(port, '/?app=com.example.a');
    assert.equal(again.port, a.port, 'a second connection reuses the running renderer');
    assert.equal((await hubAt(port)).apps.filter((x) => x.status === 'ready').length, 2);
  } finally {
    await hub.close();
  }
});

test('a connection that names no app, or an unknown one, is refused with what the hub serves', async () => {
  const hub = hubOf({ apps: [script('com.example.a'), script('com.example.b')] });
  const port = await hub.listening;
  try {
    const none = await fetch(`http://127.0.0.1:${port}/`, { headers: { upgrade: 'websocket', connection: 'upgrade' } }).catch((e) => e);
    assert.ok(none instanceof Error || none.status === 404);
    assert.deepEqual(await ask(port, '/'), { failed: true }, 'two apps and no name: which one is not guessed');
    assert.deepEqual(await ask(port, '/?app=com.example.zzz'), { failed: true });
  } finally {
    await hub.close();
  }
  const single = hubOf({ apps: [script('com.example.only')] });
  const p2 = await single.listening;
  try {
    assert.equal((await ask(p2, '/')).app, 'com.example.only', 'one app: a page from before the hub still reaches it');
  } finally {
    await single.close();
  }
});

test('a renderer that dies is started again by the next connection; one that cannot start says why', async () => {
  const hub = hubOf({ apps: [script('com.example.a'), script('com.example.broken', 'FAKE_FAIL=1 ')] });
  const port = await hub.listening;
  try {
    const first = await ask(port, '/?app=com.example.a');
    const ws = new WebSocket(`ws://127.0.0.1:${port}/?app=com.example.a`);
    await new Promise((open) => (ws.onopen = open));
    ws.send(JSON.stringify({ type: 'crash' }));
    await new Promise((closed) => (ws.onclose = closed));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(hub.status().find((a) => a.id === 'com.example.a').status, 'stopped');
    const after = await ask(port, '/?app=com.example.a');
    assert.equal(after.app, 'com.example.a');
    assert.notEqual(after.port, first.port, 'a new process');
    assert.equal(hub.status().find((a) => a.id === 'com.example.a').restarts, 1);
    await assert.rejects(hubStart(port, 'com.example.broken'), /BUILD FAILED/, 'its last lines are the reason');
  } finally {
    await hub.close();
  }
});

test('the hub stops a renderer with its token — a public one included — and an idle one by itself', async () => {
  const hub = hubOf({ apps: [script('com.example.a')], publicMode: true, idleMs: 300 });
  const port = await hub.listening;
  try {
    await hubStart(port, 'com.example.a');
    const refused = await ask(port, '/?app=com.example.a', { type: 'shutdown' });
    assert.equal(refused.type, 'error', 'a page cannot stop it: the token is the hub\'s');
    assert.equal(await hubStop(port, 'com.example.a'), true);
    assert.equal(hub.status()[0].status, 'stopped');
    await hubStart(port, 'com.example.a');
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(hub.status()[0].status, 'stopped', 'nobody connected for idleMs: stopped');
  } finally {
    await hub.close();
  }
});

test('the registry lists the apps `motu renderer` wrote down, and the hub serves them', async () => {
  const registry = join(dir, 'renderers.json');
  register(script('com.example.reg'), registry);
  assert.deepEqual(Object.keys(readRegistry(registry)), ['com.example.reg']);
  const hub = startHub({ port: 0, registry, logDir: join(dir, 'logs') });
  const port = await hub.listening;
  try {
    assert.equal((await ask(port, '/?app=com.example.reg')).app, 'com.example.reg');
  } finally {
    await hub.close();
  }
});

test('a starting state is a renderer of its own: kept from a running one, then started from by name', async () => {
  const snapshots = join(dir, 'snapshots');
  const hub = hubOf({ apps: [script('com.example.s')], snapshots });
  const port = await hub.listening;
  try {
    assert.deepEqual(await ask(port, '/?app=com.example.s&snapshot=demo'), { failed: true }, 'a snapshot that does not exist is refused, not replaced by a fresh start');
    await assert.rejects(hubStart(port, 'com.example.s', 5000, 'demo'), /no snapshot "demo" for com.example.s \(has: none\)/);
    const plain = await ask(port, '/?app=com.example.s');
    assert.equal(plain.snapshot, null);
    const kept = await hubSnapshot(port, 'com.example.s', 'demo');
    assert.equal(kept.name, 'demo');
    assert.deepEqual(snapshotsOf('com.example.s', snapshots), ['demo']);
    const fromDemo = await ask(port, '/?app=com.example.s&snapshot=demo');
    assert.equal(fromDemo.snapshot, 'demo', 'started from it');
    assert.notEqual(fromDemo.port, plain.port, 'its own process: two states never share one phone');
    const app = (await hubAt(port)).apps[0];
    assert.deepEqual(app.snapshots, ['demo']);
    assert.deepEqual(app.renderers.map((r) => r.key).sort(), ['com.example.s', 'com.example.s@demo']);
    await assert.rejects(hubSnapshot(port, 'com.example.s', 'Bad Name!'), /./, 'a name is checked');
  } finally {
    await hub.close();
  }
});
