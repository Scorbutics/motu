// THE RENDERER HUB: one address for every native app's renderer on this computer.
//
// A renderer runs ONE app — its own build, its classes, its native libraries in its process — and that
// stays so: two apps in one process would share what a process has once (loaded libraries, signal
// handlers, the environment, a VM that cannot be unloaded), and one app's crash would end the other's.
// What the hub removes is the PORT each of them needed. Pages, checks and the tunnel to a lagoon host
// speak to one port; the hub reads which app a connection is for (`?app=<id>`, the id every page already
// carries) and pipes it to that app's renderer, starting it on the first connection, on a port it picks.
//
// It reads the request and then pipes bytes both ways: the WebSocket handshake, the renderer's origin
// check and NRP itself stay the renderer's. Its own questions are plain HTTP on the same port, from this
// computer only:
//
//   GET  /__hub                 { hub: true, apps: [{ id, aliases, status, port, connections, … }] }
//   POST /__hub/start?app=<id>  answers once that app's renderer is ready (it builds on a first start)
//   POST /__hub/stop?app=<id>   stops it (the next connection starts it again)
//   POST /__hub/snapshot?app=<id>&name=<name>   keeps that renderer's app data as a starting state
//
// A STARTING STATE (`&snapshot=<name>`, on any of the above and on a page's connection): the app begins
// from a snapshot of its data (packages/android AppData) — kept under ~/.cache/motu/snapshots/<id>/<name>
// (MOTU_SNAPSHOTS). Data is restored only when a renderer starts, so each (app, snapshot) is a renderer
// of its own: two pages on two states never share one phone.
//
// Which apps it serves: the registry (~/.config/motu/renderers.json, written by `motu renderer` in each
// project) plus the projects named when it starts. An app is a renderer SCRIPT (lagoon.config.json's
// `native.renderer`) and the app id that script's renderer answers `hello` with.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';

const configHome = () => process.env.XDG_CONFIG_HOME || resolve(homedir(), '.config');
const cacheHome = () => process.env.XDG_CACHE_HOME || resolve(homedir(), '.cache');

/** Where `motu renderer` writes down the apps this computer can render (MOTU_RENDERERS overrides). */
export function registryFile() {
  return process.env.MOTU_RENDERERS || resolve(configHome(), 'motu', 'renderers.json');
}

/** { [id]: { script, project, aliases } } — what the registry holds (an unreadable one: nothing). */
export function readRegistry(file = registryFile()) {
  try {
    const apps = JSON.parse(readFileSync(file, 'utf8'))?.apps;
    return apps && typeof apps === 'object' ? apps : {};
  } catch {
    return {};
  }
}

/** Writes [entry] down under its id, replacing what was there. */
export function register(entry, file = registryFile()) {
  const apps = readRegistry(file);
  apps[entry.id] = { script: entry.script, project: entry.project, aliases: entry.aliases ?? [] };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ apps }, null, 2) + '\n');
}

/**
 * The app a motu project renders: its id (the Android applicationId, else its publish slug, else the
 * folder's name), its declared renderer script, and the names a published lagoon may ask it by.
 * Null when the project declares no renderer.
 */
export async function projectApp(projectDir) {
  const dir = resolve(projectDir);
  let config = {};
  try { config = JSON.parse(readFileSync(resolve(dir, 'motu.config.json'), 'utf8')); } catch { /* defaults */ }
  const lagoonDir = resolve(dir, config.lagoon ?? 'roots/lagoon');
  let script;
  try { script = JSON.parse(readFileSync(resolve(lagoonDir, 'lagoon.config.json'), 'utf8'))?.native?.renderer; } catch { /* none */ }
  if (typeof script !== 'string' || !script) return null;
  const { nativeAppId } = await import('./native-inputs.mjs');
  const slug = config.publishAs?.slug;
  const id = nativeAppId(lagoonDir) || slug || basename(dir);
  return { id, script: resolve(lagoonDir, script), project: dir, aliases: slug && slug !== id ? [slug] : [] };
}

/** Where snapshots are kept: <root>/<app id>/<name>/ (MOTU_SNAPSHOTS overrides). */
export function snapshotRoot() {
  return process.env.MOTU_SNAPSHOTS || resolve(cacheHome(), 'motu', 'snapshots');
}

const SNAPSHOT_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** The snapshots kept for [id], by name. */
export function snapshotsOf(id, root = snapshotRoot()) {
  try {
    return readdirSync(resolve(root, id)).filter((n) => SNAPSHOT_NAME.test(n) && statSync(resolve(root, id, n)).isDirectory()).sort();
  } catch {
    return [];
  }
}

/** A port nothing listens on, now. */
function freePort() {
  return new Promise((done, fail) => {
    const s = createServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
  });
}

const READY = /MOTU_RENDERER_READY/;

/**
 * Starts a hub on [port]. `apps`: entries ({ id, script, aliases }) it serves besides the registry's;
 * `defaultApp`: the app a connection that names none goes to (else the only one, else refused);
 * `origins`: the pages its renderers accept; `idleMs`: a renderer no page has been connected to for
 * that long is stopped (0: never; a hidden page lets go of its connection after 30 s, so a forgotten tab
 * does not count); `warm`: ids started at once and never stopped for idleness; `publicMode`: its
 * renderers serve a published lagoon (-Pmotu.renderer.public=true); `env`: added to every renderer's.
 */
export function startHub({
  port = 8787, host = '127.0.0.1', apps = [], defaultApp, origins = [], idleMs = 60_000, warm = [],
  publicMode = false, env = {}, registry = registryFile(), logDir = resolve(cacheHome(), 'motu', 'renderers'),
  onLine = () => {}, onEvent = () => {}, snapshots = snapshotRoot(),
} = {}) {
  const given = new Map(apps.map((a) => [a.id, a]));
  /** key (id, or id@snapshot) → { entry, snapshot, status, port, child, token, waiters, connections, idleTimer, said, restarts, error, startedAt } */
  const running = new Map();
  mkdirSync(logDir, { recursive: true });

  const known = () => {
    const all = new Map(Object.entries(readRegistry(registry)).map(([id, a]) => [id, { id, ...a }]));
    for (const [id, a] of given) all.set(id, a);
    return all;
  };
  /** The app a request names (its id or an alias); `undefined` when it names none. */
  const resolveApp = (name) => {
    const all = known();
    if (name == null || name === '') {
      if (defaultApp && all.has(defaultApp)) return all.get(defaultApp);
      return all.size === 1 ? [...all.values()][0] : undefined;
    }
    if (all.has(name)) return all.get(name);
    for (const a of all.values()) if ((a.aliases ?? []).includes(name)) return a;
    return null;
  };
  const keyOf = (id, snapshot) => (snapshot ? `${id}@${snapshot}` : id);
  const stateOf = (entry, snapshot) => {
    const key = keyOf(entry.id, snapshot);
    let s = running.get(key);
    if (!s) running.set(key, (s = { key, entry, snapshot, status: 'stopped', waiters: [], connections: 0, restarts: 0, said: '' }));
    s.entry = entry;
    return s;
  };
  /** Why [snapshot] cannot be a starting state of [entry], or null. */
  const snapshotProblem = (entry, snapshot) => {
    if (!snapshot) return null;
    if (!SNAPSHOT_NAME.test(snapshot)) return `"${snapshot}" is not a snapshot name`;
    const has = snapshotsOf(entry.id, snapshots);
    return has.includes(snapshot) ? null : `no snapshot "${snapshot}" for ${entry.id} (has: ${has.join(', ') || 'none'})`;
  };

  /** Resolves with the renderer's port once it is ready; rejects with why it could not start. */
  function ensure(entry, snapshot) {
    const problem = snapshotProblem(entry, snapshot);
    if (problem) return Promise.reject(Object.assign(new Error(problem), { notFound: true }));
    const s = stateOf(entry, snapshot);
    if (s.status === 'ready') return Promise.resolve(s.port);
    const waiting = new Promise((ready, failed) => s.waiters.push({ ready, failed }));
    if (s.status !== 'starting') void launch(s);
    return waiting;
  }

  async function launch(s) {
    const { entry } = s;
    s.status = 'starting';
    s.error = undefined;
    s.said = '';
    if (!existsSync(entry.script)) return settle(s, new Error(`${entry.id}: its renderer script ${entry.script} does not exist`));
    s.port = await freePort();
    s.token = randomBytes(16).toString('hex');
    s.startedAt = Date.now();
    const log = resolve(logDir, `${s.key}.log`);
    appendFileSync(log, `\n--- ${new Date().toISOString()} started by the hub on port ${s.port}${s.snapshot ? ` from snapshot ${s.snapshot}` : ''}\n`);
    onEvent({ app: s.key, event: 'starting', port: s.port, log });
    const child = spawn(entry.script, publicMode ? ['-Pmotu.renderer.public=true'] : [], {
      env: {
        ...process.env, ...env, MOTU_RENDERER_PORT: String(s.port), MOTU_RENDERER_HOST: '127.0.0.1',
        MOTU_RENDERER_ORIGINS: origins.join(','), MOTU_RENDERER_TOKEN: s.token,
        MOTU_SNAPSHOTS: snapshots, MOTU_RENDERER_SNAPSHOT: s.snapshot ?? '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own process group: stopping the hub's renderer stops what it started (a Gradle client).
      detached: true,
    });
    s.child = child;
    const read = (chunk) => {
      const text = chunk.toString();
      appendFileSync(log, text);
      for (const line of text.split('\n')) if (line.trim()) onLine(s.key, line);
      s.said = (s.said + text).slice(-4000);
      if (s.status === 'starting' && READY.test(s.said)) {
        s.status = 'ready';
        onEvent({ app: s.key, event: 'ready', port: s.port, ms: Date.now() - s.startedAt });
        settle(s);
        idle(s);
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', (code, signal) => {
      if (s.child !== child) return;
      const was = s.status;
      s.child = undefined;
      s.status = 'stopped';
      clearTimeout(s.idleTimer);
      if (was === 'starting') {
        s.error = `exited (${code ?? signal}) before it was ready:\n${s.said.trim().split('\n').slice(-15).join('\n')}`;
        settle(s, new Error(`${s.key}: ${s.error}`));
      } else if (!s.stopping) {
        s.restarts++;
        s.error = `exited (${code ?? signal}) while serving; the next connection starts it again`;
      }
      s.stopping = false;
      onEvent({ app: s.key, event: 'exited', code: code ?? signal, was });
    });
    child.once('error', (err) => settle(s, err));
  }

  function settle(s, err) {
    if (err) { s.status = 'failed'; s.error ??= err.message; }
    for (const w of s.waiters.splice(0)) err ? w.failed(err) : w.ready(s.port);
  }

  /** Nobody connected: stopped after idleMs, unless kept warm. */
  function idle(s) {
    clearTimeout(s.idleTimer);
    if (!idleMs || s.connections > 0 || warm.includes(s.key) || s.status !== 'ready') return;
    s.idleTimer = setTimeout(() => void stop(s.key, 'idle'), idleMs);
    s.idleTimer.unref?.();
  }

  /** Stops a renderer (its key: the app id, or id@snapshot): asked to shut down with its token, then ended. */
  async function stop(key, why = 'asked') {
    const s = running.get(key);
    const id = key;
    if (!s?.child) return false;
    s.stopping = true;
    const child = s.child;
    onEvent({ app: id, event: 'stopping', why });
    if (s.status === 'ready') {
      await new Promise((done) => {
        const ws = connect({ port: s.port, host: '127.0.0.1' });
        const key = randomBytes(16).toString('base64');
        ws.once('connect', () => ws.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
        ws.once('data', () => { ws.write(maskedText(JSON.stringify({ type: 'shutdown', token: s.token }))); setTimeout(() => { ws.destroy(); done(); }, 300); });
        ws.once('error', done);
        setTimeout(() => { ws.destroy(); done(); }, 3000);
      });
    }
    const gone = new Promise((done) => (child.exitCode != null || child.signalCode ? done() : child.once('exit', done)));
    const late = setTimeout(() => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } }, 10_000);
    const later = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, 25_000);
    await gone;
    clearTimeout(late);
    clearTimeout(later);
    return true;
  }

  /** Asks a running renderer to keep its app's data as snapshot [name] (with its token). */
  function saveSnapshot(s, name) {
    return new Promise((done, fail) => {
      const ws = new WebSocket(`ws://127.0.0.1:${s.port}`);
      const timer = setTimeout(() => { ws.close(); fail(new Error('the renderer did not answer the snapshot in 5 minutes')); }, 300_000);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'snapshot', name, token: s.token, seq: 1 }));
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m.seq !== 1) return;
        clearTimeout(timer);
        ws.close();
        if (m.type === 'settled' && m.snapshot) done(m.snapshot);
        else fail(new Error(m.message ?? `the renderer answered ${m.type}`));
      };
      ws.onerror = () => { clearTimeout(timer); fail(new Error('could not reach the renderer')); };
    });
  }

  /** Every app, with its snapshots; then a row per renderer (an app's, or an app's from a snapshot). */
  const status = () => {
    const all = known();
    return [...all.values()].map((a) => {
      const instances = [...running.values()].filter((s) => s.entry.id === a.id);
      const plain = running.get(a.id);
      return {
        id: a.id, aliases: a.aliases ?? [], script: a.script, status: plain?.status ?? 'stopped', port: plain?.status === 'ready' ? plain.port : null,
        connections: plain?.connections ?? 0, restarts: plain?.restarts ?? 0, error: plain?.error ?? null, warm: warm.includes(a.id),
        snapshots: snapshotsOf(a.id, snapshots),
        renderers: instances.map((s) => ({
          key: s.key, snapshot: s.snapshot ?? null, status: s.status, port: s.status === 'ready' ? s.port : null,
          connections: s.connections, restarts: s.restarts, error: s.error ?? null,
        })),
      };
    });
  };

  const httpAnswer = (sock, code, body) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const type = typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json';
    sock.end(`HTTP/1.1 ${code} ${code === 200 ? 'OK' : code === 404 ? 'Not Found' : code === 403 ? 'Forbidden' : code === 400 ? 'Bad Request' : 'Service Unavailable'}\r\ncontent-type: ${type}\r\ncontent-length: ${Buffer.byteLength(text)}\r\nconnection: close\r\n\r\n${text}`);
  };

  const server = createServer((client) => {
    let head = Buffer.alloc(0);
    const onData = async (chunk) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) {
        if (head.length > 16384) client.destroy();
        return;
      }
      client.off('data', onData);
      client.pause();
      const lines = head.subarray(0, end).toString('latin1').split('\r\n');
      const [method, target = '/'] = lines[0].split(' ');
      const url = new URL(target, 'http://hub');
      const upgrade = lines.some((l) => /^upgrade:\s*websocket/i.test(l));
      const loopback = /^(::ffff:)?127\.|^::1$/.test(client.remoteAddress ?? '');

      if (!upgrade && url.pathname.startsWith('/__hub')) {
        if (!loopback) return httpAnswer(client, 403, 'the hub answers this computer only\n');
        if (method === 'GET' && url.pathname === '/__hub') return httpAnswer(client, 200, { hub: true, port: server.address()?.port, apps: status() });
        const entry = resolveApp(url.searchParams.get('app'));
        if (!entry) return httpAnswer(client, 404, { error: `no app ${url.searchParams.get('app') ?? '(none named)'}; serves: ${[...known().keys()].join(', ') || 'nothing'}` });
        const snapshot = url.searchParams.get('snapshot') || undefined;
        if (method === 'POST' && url.pathname === '/__hub/start') {
          try { return httpAnswer(client, 200, { ok: true, app: entry.id, snapshot: snapshot ?? null, port: await ensure(entry, snapshot) }); }
          catch (err) { return httpAnswer(client, err.notFound ? 404 : 503, { error: err.message }); }
        }
        if (method === 'POST' && url.pathname === '/__hub/stop') return httpAnswer(client, 200, { ok: true, app: entry.id, stopped: await stop(keyOf(entry.id, snapshot)) });
        if (method === 'POST' && url.pathname === '/__hub/snapshot') {
          const s = running.get(keyOf(entry.id, snapshot));
          const name = url.searchParams.get('name') ?? '';
          if (!SNAPSHOT_NAME.test(name)) return httpAnswer(client, 400, { error: `a snapshot name is lower-case letters, digits, '.', '-' or '_' (got "${name}")` });
          if (s?.status !== 'ready') return httpAnswer(client, 404, { error: `${keyOf(entry.id, snapshot)} is not running: open the app in the state to keep first` });
          try { return httpAnswer(client, 200, { ok: true, app: entry.id, snapshot: await saveSnapshot(s, name) }); }
          catch (err) { return httpAnswer(client, 400, { error: err.message }); }
        }
        return httpAnswer(client, 404, { error: `${method} ${url.pathname}: not a hub question` });
      }
      if (!upgrade) return httpAnswer(client, 404, 'a renderer hub: connect with a WebSocket and ?app=<id>; GET /__hub lists the apps\n');

      const name = url.searchParams.get('app');
      const entry = resolveApp(name);
      if (!entry) {
        const all = [...known().keys()];
        return httpAnswer(client, 404, name ? `no renderer for app ${name} here (serves: ${all.join(', ') || 'nothing'})\n`
          : `say which app: ?app=<id> (serves: ${all.join(', ') || 'nothing'})\n`);
      }
      const snapshot = url.searchParams.get('snapshot') || undefined;
      let port;
      try {
        // A first connection waits through the start (a build, then the sandbox): the handshake is held,
        // and a page simply sees its renderer arrive.
        port = await ensure(entry, snapshot);
      } catch (err) {
        return httpAnswer(client, err.notFound ? 404 : 503, `${err.message}\n`);
      }
      if (client.destroyed) return;
      const s = stateOf(entry, snapshot);
      s.connections++;
      clearTimeout(s.idleTimer);
      const upstream = connect({ port, host: '127.0.0.1' }, () => {
        upstream.write(head);
        client.pipe(upstream);
        upstream.pipe(client);
        client.resume();
      });
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        client.destroy();
        upstream.destroy();
        s.connections--;
        idle(s);
      };
      upstream.on('error', close);
      client.on('error', close);
      upstream.on('close', close);
      client.on('close', close);
    };
    client.on('data', onData);
    client.on('error', () => client.destroy());
  });

  const listeningOn = new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      for (const id of warm) {
        const entry = resolveApp(id);
        if (entry) ensure(entry).catch(() => { /* said by onEvent */ });
      }
      done(server.address().port);
    });
  });

  return {
    server,
    listening: listeningOn,
    status,
    resolveApp,
    start: (id, snapshot) => { const e = resolveApp(id); return e ? ensure(e, snapshot) : Promise.reject(new Error(`no app ${id}`)); },
    stop,
    async close() {
      server.close();
      await Promise.all([...running.keys()].map((id) => stop(id, 'hub closing')));
    },
  };
}

/** A client-to-server WebSocket text frame (masked, as a client's must be). */
function maskedText(text) {
  const data = Buffer.from(text);
  const mask = randomBytes(4);
  const len = data.length;
  const header = len < 126 ? Buffer.from([0x81, 0x80 | len]) : Buffer.from([0x81, 0x80 | 126, len >> 8, len & 255]);
  const body = Buffer.alloc(len);
  for (let i = 0; i < len; i++) body[i] = data[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, body]);
}

/** The hub on [port] of this computer, as it describes itself; null when what listens there is no hub. */
export async function hubAt(port, host = '127.0.0.1') {
  try {
    const r = await fetch(`http://${host}:${port}/__hub`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const body = await r.json();
    return body?.hub ? body : null;
  } catch {
    return null;
  }
}

const query = (app, snapshot) => `app=${encodeURIComponent(app)}${snapshot ? `&snapshot=${encodeURIComponent(snapshot)}` : ''}`;

/** Asks the hub on [port] to start [app]'s renderer; resolves when it is ready, rejects with why not. */
export async function hubStart(port, app, timeoutMs = 20 * 60_000, snapshot) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/start?${query(app, snapshot)}`, { method: 'POST', signal: AbortSignal.timeout(timeoutMs) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `the hub answered ${r.status}`);
  return body.port;
}

/** Asks the hub on [port] to stop [app]'s renderer (the one started from [snapshot], if named). */
export async function hubStop(port, app, snapshot) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/stop?${query(app, snapshot)}`, { method: 'POST', signal: AbortSignal.timeout(60_000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `the hub answered ${r.status}`);
  return body.stopped;
}

/** Asks the hub on [port] to keep the app data of [app]'s running renderer (the one from [from]) as [name]. */
export async function hubSnapshot(port, app, name, from) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/snapshot?${query(app, from)}&name=${encodeURIComponent(name)}`, { method: 'POST', signal: AbortSignal.timeout(6 * 60_000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `the hub answered ${r.status}`);
  return body.snapshot;
}
