// The renderer hub: one port, each app's renderer started on its first connection, on a port it picks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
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

/**
 * Opens ws://127.0.0.1:<port><path>, says hello, resolves with the first message from the renderer (or
 * the failure), with the hub's `booting` messages that came before it as `booting`.
 */
function ask(port, path, msg = { type: 'hello', seq: 1 }) {
  return new Promise((done) => {
    const booting = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    ws.onopen = () => ws.send(JSON.stringify(msg));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type === 'booting') return void booting.push(m);
      done({ ...m, booting });
      ws.close();
    };
    ws.onerror = () => done({ failed: true, booting });
    ws.onclose = (e) => done({ failed: true, booting, reason: e.reason });
  });
}

/** A page that stays open on [path]: its first message from the renderer, and how to close it. */
function open(port, path) {
  return new Promise((done, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', seq: 1 }));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type !== 'booting') done({ first: m, close: () => ws.close() });
    };
    ws.onerror = () => fail(new Error(`could not open ${path}`));
  });
}

/** [fn]'s first truthy answer, asked every 50 ms for up to [ms]. */
async function until(fn, ms = 8000, what = 'the condition') {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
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
    assert.equal((await ask(port, '/')).failed, true, 'two apps and no name: which one is not guessed');
    assert.equal((await ask(port, '/?app=com.example.zzz')).failed, true);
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
    assert.equal((await ask(port, '/?app=com.example.s&snapshot=demo')).failed, true, 'a snapshot that does not exist is refused, not replaced by a fresh start');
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
    assert.deepEqual(app.renderers.filter((r) => !r.spare).map((r) => r.key).sort(), ['com.example.s', 'com.example.s@demo']);
    await assert.rejects(hubSnapshot(port, 'com.example.s', 'Bad Name!'), /./, 'a name is checked');
  } finally {
    await hub.close();
  }
});

test('a page waiting on a starting renderer is told each step, and joined to it once it is ready', async () => {
  const hub = hubOf({ apps: [script('com.example.steps', 'FAKE_STEPS=1 '), script('com.example.broken', 'FAKE_FAIL=1 ')] });
  const port = await hub.listening;
  try {
    const cold = await ask(port, '/?app=com.example.steps');
    assert.equal(cold.app, 'com.example.steps', 'then the renderer answers the hello the page sent while it waited');
    assert.deepEqual([...new Set(cold.booting.map((b) => b.step))], ['build', 'android', 'snapshot', 'host']);
    assert.match(cold.booting.findLast((b) => b.step === 'snapshot').label, /Restored snapshot "demo": 12 files/, "a step's label says what it did");
    await hub.stop('com.example.steps');
    const again = await ask(port, '/?app=com.example.steps');
    assert.equal(again.booting[0].step, 'build', "a new start is told from its beginning, not the last one's steps");
    assert.equal(again.booting.filter((b) => b.step === 'build').length, 1);
    const warm = await ask(port, '/?app=com.example.steps');
    assert.deepEqual(warm.booting, [], 'a renderer already running: joined at once, nothing to tell');
    assert.equal(warm.port, again.port);
    const broken = await ask(port, '/?app=com.example.broken');
    assert.equal(broken.failed, true);
    assert.match(broken.booting.at(-1).failed, /BUILD FAILED/, 'a start that fails says why to the page waiting on it');
  } finally {
    await hub.close();
  }
});

test('while a page of an app is open a spare waits; the next state takes it, and another boots behind it', async () => {
  const snapshots = join(dir, 'spare-snapshots');
  for (const name of ['demo', 'other']) mkdirSync(join(snapshots, 'com.example.sp', name), { recursive: true });
  const events = [];
  const hub = hubOf({ apps: [script('com.example.sp'), script('com.example.old', 'FAKE_NO_SPARE=1 ')], snapshots, idleMs: 400, onEvent: (e) => events.push(e) });
  const port = await hub.listening;
  const spareOf = (id) => hub.status().find((a) => a.id === id).renderers.find((r) => r.spare);
  try {
    await hubStart(port, 'com.example.sp');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(spareOf('com.example.sp'), undefined, 'started with no page open: no spare');
    const page = await open(port, '/?app=com.example.sp');
    const waiting = await until(() => spareOf('com.example.sp')?.status === 'waiting' && spareOf('com.example.sp'), 8000, 'a waiting spare');
    const demo = await ask(port, '/?app=com.example.sp&snapshot=demo');
    assert.equal(demo.snapshot, 'demo', 'the spare was told its state, and started from it');
    assert.equal(demo.port, waiting.port, 'the state took the spare: the same process, already booted');
    assert.ok(demo.booting.some((b) => /a spare renderer was waiting/.test(b.label ?? '')), 'the page waiting on it is told so');
    const next = await until(() => { const s = spareOf('com.example.sp'); return s?.status === 'waiting' && s.port !== demo.port && s; }, 8000, 'the next spare');
    const other = await ask(port, '/?app=com.example.sp&snapshot=other');
    assert.equal(other.snapshot, 'other');
    assert.equal(other.port, next.port, 'one spare per app, used by whichever state comes next');
    page.close();
    await until(() => !spareOf('com.example.sp'), 8000, 'the spare to stop once no page of the app is open');
    const old = await open(port, '/?app=com.example.old');
    await until(() => events.some((e) => e.app === 'com.example.old~spare' && e.event === 'no-spare'), 8000, 'the old script to be found out');
    await until(() => !spareOf('com.example.old'), 8000, 'its spare to be stopped');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(spareOf('com.example.old'), undefined, 'and not asked again');
    assert.equal((await ask(port, '/?app=com.example.old')).app, 'com.example.old', 'the app itself still runs as before');
    old.close();
  } finally {
    await hub.close();
  }
});

test('a page has a renderer of its own: its reconnects find it, another page (a reload) gets the spare', async () => {
  const hub = hubOf({ apps: [script('com.example.ses')], idleMs: 400 });
  const port = await hub.listening;
  const spare = () => hub.status()[0].renderers.find((r) => r.spare && r.status === 'waiting');
  try {
    const started = await hubStart(port, 'com.example.ses');
    const first = await open(port, '/?app=com.example.ses&session=one');
    assert.equal(first.first.port, started, 'the first page takes the renderer a check started, rather than another');
    const again = await ask(port, '/?app=com.example.ses&session=one');
    assert.equal(again.port, started, 'the same page connecting again: its own renderer');
    const waiting = await until(spare, 8000, 'a waiting spare');
    const reload = await ask(port, '/?app=com.example.ses&session=two');
    assert.notEqual(reload.port, started, 'another page never gets a phone whose app a page already ran');
    assert.equal(reload.port, waiting.port, 'it takes the spare');
    assert.equal((await ask(port, '/?app=com.example.ses')).port, started, 'a connection with no page session shares the app\'s renderer');
    first.close();
    await until(() => !hub.status()[0].renderers.some((r) => r.key.includes('#') || r.session), 8000, 'the pages\' renderers to stop once their pages left');
  } finally {
    await hub.close();
  }
});
