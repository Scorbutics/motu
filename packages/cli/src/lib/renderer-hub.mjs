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
// ONE PAGE, ONE PHONE (`&session=<id>`, sent by a page's app screen, kept for as long as the page lives): an
// app that ran cannot be put back to its starting state in the same process — its statics and its native
// libraries (a VM, its threads, its sockets) outlive any reset. So a renderer is bound to the first page
// session that connects to it, and a reconnect of that page (a hidden tab shown again) finds it; another
// page — a reload included — gets a renderer of its own, the spare when there is one. A session's renderer
// stops idleMs after its page leaves, as any. A connection with no session (islands, `/__hub/start`, a
// check) shares the (app, snapshot)'s renderer, and the first session to come takes that one.
//
// A SPARE: while a page for an app is open, the hub keeps one more renderer of that app booted and
// waiting (packages/android Spare.kt) — the JVM, the emulated Android and the app's classes up, nothing of a
// state placed yet. A state that needs a renderer of its own (another snapshot, or one after a stop) takes
// the spare and is ready in about a second instead of a whole start, and the hub boots the next spare
// behind it. One per app, whatever the number of states; none while no page of that app is open (stopped
// after idleMs, as a renderer is). A renderer script that does not know spares (it prints
// MOTU_RENDERER_READY where a spare would wait) is stopped and not asked again.
//
// THE APP'S LAB: an app whose renderer script has a `lab/` beside it (the app's MotuAppLab, packages/android
// AppLab) gets its renderers started with it (MOTU_LAB), each on a port of its own, announced in the
// hub's status (`lab`). That is what a recipe drives (motu renderer reach), and what a page's lab panel
// reaches through its own connection (NRP `lab`).
//
// Which apps it serves: the registry (~/.config/motu/renderers.json, written by `motu renderer` in each
// project) plus the projects named when it starts. An app is a renderer SCRIPT (lagoon.config.json's
// `native.renderer`) and the app id that script's renderer answers `hello` with.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { LAB_ADAPTERS } from '@motujs/lab/node';
import { fileURLToPath } from 'node:url';

/** This CLI: what the hub runs in an app's project to read what that project declares. */
const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url));

/** Whether an app has a lab: a `lab/` beside its renderer script (the app's MotuAppLab). */
const hasLab = (entry) => existsSync(resolve(dirname(entry.script), 'lab'));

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
/** Where a renderer's start is: Gradle starting its test task, then the renderer's own steps. */
const ANDROID_STEP = /> Task \S*:testDebugUnitTest\b/;
const RENDERER_STEP = /MOTU_RENDERER_STEP (\w+)(?: (.*))?/;
/** A spare is booted and waiting for its state (Spare.kt). */
const SPARE_WAITING = /MOTU_RENDERER_SPARE port=\d+ waiting/;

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
  onLine = () => {}, onEvent = () => {}, snapshots = snapshotRoot(), spares = true,
} = {}) {
  const given = new Map(apps.map((a) => [a.id, a]));
  /** key (id, or id@snapshot) → { entry, snapshot, status, port, child, token, waiters, connections, idleTimer, said, restarts, error, startedAt } */
  const running = new Map();
  /** Apps whose renderer script does not know spares: never given one again. */
  const noSpare = new Set();
  /** app id → the timer that stops its spare once no page of the app is open. */
  const spareIdle = new Map();
  /** The hub is closing: no spare is started any more. */
  let closing = false;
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
  const spareKey = (id) => `${id}~spare`;
  const stateOf = (entry, snapshot) => {
    const key = keyOf(entry.id, snapshot);
    let s = running.get(key);
    if (!s) running.set(key, (s = { key, entry, snapshot, status: 'stopped', waiters: [], connections: 0, restarts: 0, said: '', steps: [], watchers: new Set() }));
    s.entry = entry;
    return s;
  };
  /**
   * The renderer a connection goes to. With a page's [session]: the one bound to it; else the (app,
   * snapshot)'s own renderer if no page has had it, bound now; else one of the page's own.
   */
  const instanceFor = (entry, snapshot, session) => {
    const base = stateOf(entry, snapshot);
    if (!session) return base;
    for (const r of running.values()) if (!r.spare && r.entry.id === entry.id && r.snapshot === snapshot && r.session === session) return r;
    if (!base.session) { base.session = session; return base; }
    const key = `${keyOf(entry.id, snapshot)}#${session}`;
    const s = { key, entry, snapshot, session, status: 'stopped', waiters: [], connections: 0, restarts: 0, said: '', steps: [], watchers: new Set() };
    running.set(key, s);
    return s;
  };
  /** The renderers of (app, snapshot) but spares: the shared one, and each page's. */
  const instancesOf = (id, snapshot) => [...running.values()].filter((r) => !r.spare && r.entry.id === id && r.snapshot === snapshot);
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
    return ensureState(stateOf(entry, snapshot));
  }

  /** [s]'s port once it is ready: started (from the app's spare when there is one) when it is not running. */
  function ensureState(s) {
    const { entry } = s;
    if (s.status === 'ready') return Promise.resolve(s.port);
    const waiting = new Promise((ready, failed) => s.waiters.push({ ready, failed }));
    if (s.status !== 'starting') {
      const spare = running.get(spareKey(entry.id));
      if (spare?.child && spare.status === 'starting' && !spare.stopping && !closing) adopt(spare, s);
      else void launch(s);
    }
    return waiting;
  }

  /**
   * [s] (a state that needs a renderer) takes the app's spare: its process, port and token, and what it
   * said while booting. A spare already waiting is told its state now; one still booting, once it waits.
   */
  function adopt(spare, s) {
    running.delete(spare.key);
    clearTimeout(spareIdle.get(s.entry.id));
    Object.assign(s, {
      status: 'starting', error: undefined, said: spare.said, line: spare.line, child: spare.child, port: spare.port,
      token: spare.token, startedAt: Date.now(), ctx: spare.ctx, steps: [...spare.steps], waitingSpare: spare.waitingSpare, labFile: spare.labFile,
    });
    s.ctx.s = s;
    appendFileSync(s.ctx.log, `--- ${new Date().toISOString()} this spare becomes ${s.key}\n`);
    s.ctx.log = resolve(logDir, `${s.key}.log`);
    appendFileSync(s.ctx.log, `\n--- ${new Date().toISOString()} ${s.key} takes the spare renderer on port ${s.port} (its boot: ${spare.key}.log)\n`);
    onEvent({ app: s.key, event: 'adopted', port: s.port, waiting: !!s.waitingSpare });
    if (s.waitingSpare) {
      step(s, 'android', 'Android already running: a spare renderer was waiting');
      void assign(s);
    }
    // The next spare boots once this start is over (settle), so the two do not share the machine.
  }

  /** Tells a waiting spare (Spare.kt) its state, or to stop: resolves with its answer. */
  function tellSpare(s, line) {
    return new Promise((done, fail) => {
      const sock = connect({ port: s.port, host: '127.0.0.1' });
      let reply = '';
      const timer = setTimeout(() => { sock.destroy(); fail(new Error('the spare did not answer')); }, 10_000);
      sock.once('connect', () => sock.write(`${line} ${s.token}${line === 'MOTU_ASSIGN' ? ` ${s.snapshot ?? ''}` : ''}\n`));
      sock.on('data', (d) => {
        reply += d;
        if (!reply.includes('\n')) return;
        clearTimeout(timer);
        // The hub hangs up first: the port is the renderer's again at once.
        sock.end();
        done(reply.trim());
      });
      sock.once('error', (err) => { clearTimeout(timer); fail(err); });
    });
  }

  async function assign(s) {
    s.waitingSpare = false;
    let answer;
    try { answer = await tellSpare(s, 'MOTU_ASSIGN'); } catch (err) { answer = err.message; }
    if (answer === 'OK') return;
    try { process.kill(-s.child.pid, 'SIGTERM'); } catch { /* gone */ }
    settle(s, new Error(`${s.key}: the spare renderer refused its state (${answer})`));
  }

  /**
   * The app of [entry] has a page open: keep a spare booted for it (once no start of the app is under way).
   * No page: its spare is stopped after idleMs.
   */
  function wantSpare(entry) {
    if (!spares || closing || noSpare.has(entry.id)) return;
    const mine = [...running.values()].filter((r) => r.entry.id === entry.id && !r.spare);
    const key = spareKey(entry.id);
    const spare = running.get(key);
    if (mine.some((r) => r.connections > 0)) {
      clearTimeout(spareIdle.get(entry.id));
      spareIdle.delete(entry.id);
      // One spare: a spare still choosing its port has no process yet, and is one all the same.
      if (spare || mine.some((r) => r.status === 'starting')) return;
      const s = { key, entry, spare: true, status: 'stopped', waiters: [], connections: 0, restarts: 0, said: '', steps: [], watchers: new Set() };
      running.set(key, s);
      void launch(s);
    } else if (spare?.child && !spareIdle.has(entry.id) && idleMs) {
      const timer = setTimeout(() => { spareIdle.delete(entry.id); void stop(key, 'no page of the app open'); }, idleMs);
      timer.unref?.();
      spareIdle.set(entry.id, timer);
    }
  }

  async function launch(s) {
    const { entry } = s;
    s.status = 'starting';
    s.error = undefined;
    s.said = '';
    s.line = '';
    s.steps = [];
    s.waitingSpare = false;
    step(s, 'build');
    if (!existsSync(entry.script)) return settle(s, new Error(`${entry.id}: its renderer script ${entry.script} does not exist`));
    s.port = await freePort();
    s.token = randomBytes(16).toString('hex');
    s.startedAt = Date.now();
    // What reads the process's output follows the state it serves: a spare's becomes the state's that takes it.
    const ctx = (s.ctx = { s, log: resolve(logDir, `${s.key}.log`) });
    // The app's lab, when it has one: on a port of its own, announced in a file the status reads.
    const lab = hasLab(entry);
    s.labFile = lab ? resolve(logDir, `lab-${s.port}.port`) : undefined;
    if (s.labFile) rmSync(s.labFile, { force: true });
    appendFileSync(ctx.log, `\n--- ${new Date().toISOString()} started by the hub on port ${s.port}${s.snapshot ? ` from snapshot ${s.snapshot}` : ''}${s.spare ? ' as a spare' : ''}\n`);
    onEvent({ app: s.key, event: 'starting', port: s.port, log: ctx.log });
    const child = spawn(entry.script, publicMode ? ['-Pmotu.renderer.public=true'] : [], {
      env: {
        ...process.env, ...env, MOTU_RENDERER_PORT: String(s.port), MOTU_RENDERER_HOST: '127.0.0.1',
        MOTU_RENDERER_ORIGINS: origins.join(','), MOTU_RENDERER_TOKEN: s.token,
        MOTU_SNAPSHOTS: snapshots, MOTU_RENDERER_SNAPSHOT: s.snapshot ?? '', MOTU_RENDERER_SPARE: s.spare ? '1' : '',
        ...(lab ? { MOTU_LAB: '1', MOTU_LAB_PORT: '0', MOTU_LAB_PORT_FILE: s.labFile, MOTU_LAB_ADAPTERS: LAB_ADAPTERS } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own process group: stopping the hub's renderer stops what it started (a Gradle client).
      detached: true,
    });
    s.child = child;
    const read = (chunk) => {
      const { s } = ctx;
      const text = chunk.toString();
      appendFileSync(ctx.log, text);
      for (const line of text.split('\n')) if (line.trim()) onLine(s.key, line);
      // Whole lines only: a step's line may arrive in two pieces.
      const lines = (s.line + text).split('\n');
      s.line = lines.pop();
      if (s.status === 'starting') for (const line of lines) {
        const said = RENDERER_STEP.exec(line);
        if (said) step(s, said[1], said[2]?.trim() || undefined);
        else if (ANDROID_STEP.test(line)) step(s, 'android');
      }
      s.said = (s.said + text).slice(-4000);
      if (s.status === 'starting' && !s.waitingSpare && lines.some((l) => SPARE_WAITING.test(l))) {
        s.said = '';
        if (s.spare) {
          s.waitingSpare = true;
          onEvent({ app: s.key, event: 'spare', ms: Date.now() - s.startedAt });
          wantSpare(s.entry);
        } else {
          // Taken while it was booting: told its state now that it listens.
          void assign(s);
        }
        return;
      }
      if (s.status === 'starting' && s.spare && READY.test(s.said)) {
        // This renderer started a state of its own instead of waiting: its script does not know spares.
        noSpare.add(s.entry.id);
        onEvent({ app: s.key, event: 'no-spare', why: 'its renderer does not wait as a spare' });
        void stop(s.key, 'not a spare');
        return;
      }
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
      const { s } = ctx;
      if (s.child !== child) return;
      const was = s.status;
      s.child = undefined;
      s.status = 'stopped';
      clearTimeout(s.idleTimer);
      if (s.spare && s.stopping) {
        // A spare ended on purpose: nothing failed, and the app's next page may boot another.
        if (running.get(s.key) === s) running.delete(s.key);
        onEvent({ app: s.key, event: 'exited', code: code ?? signal, was });
        return;
      }
      if (was === 'starting') {
        s.error = `exited (${code ?? signal}) before it was ready:\n${s.said.trim().split('\n').slice(-15).join('\n')}`;
        settle(s, new Error(`${s.key}: ${s.error}`));
      } else if (!s.stopping) {
        s.restarts++;
        s.error = `exited (${code ?? signal}) while serving; the next connection starts it again`;
      }
      s.stopping = false;
      // Its page's phone is gone: the (app, snapshot)'s own renderer is free for the next page, and a
      // page's own is forgotten (that page reconnecting is given another).
      if (s.session) {
        if (s.key.includes('#')) { if (running.get(s.key) === s) running.delete(s.key); } else s.session = undefined;
      }
      onEvent({ app: s.key, event: 'exited', code: code ?? signal, was });
    });
    child.once('error', (err) => settle(ctx.s, err));
  }

  /** The start of [s] is at [id] (a PROCESS_BOOT step): told to every page waiting on it. */
  function step(s, id, label) {
    s.steps.push({ step: id, ...(label ? { label } : {}) });
    for (const tell of s.watchers) tell({ step: id, ...(label ? { label } : {}) });
  }

  function settle(s, err) {
    if (err) { s.status = 'failed'; s.error ??= err.message; }
    for (const w of s.waiters.splice(0)) err ? w.failed(err) : w.ready(s.port);
    if (s.spare) return;
    // A start is over: a spare failed before may be tried again, and the app's next one may boot.
    if (!err && running.get(spareKey(s.entry.id))?.status === 'failed') running.delete(spareKey(s.entry.id));
    wantSpare(s.entry);
  }

  /** Nobody connected: stopped after idleMs, unless kept warm. */
  function idle(s) {
    clearTimeout(s.idleTimer);
    if (!s.spare) wantSpare(s.entry);
    if (!idleMs || s.connections > 0 || warm.includes(s.key) || s.status !== 'ready') return;
    // HELD by a run with no page (a recipe, `/__hub/start?…&hold=1`): kept until it stops it, at most 10 min.
    s.idleTimer = setTimeout(() => void stop(s.key, s.held ? 'held too long' : 'idle'), s.held ? Math.max(idleMs, 600_000) : idleMs);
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
    if (s.spare) {
      // A spare holds no page and no state: told to end if it waits, ended at once if it is still booting.
      if (!(s.waitingSpare && (await tellSpare(s, 'MOTU_STOP').catch(() => '')) === 'OK')) {
        try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ }
      }
    } else if (s.status === 'ready') {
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

  /** One NRP request to a running renderer, with the hub's token: resolves with its settled answer. */
  function askRenderer(s, msg, what) {
    return new Promise((done, fail) => {
      const ws = new WebSocket(`ws://127.0.0.1:${s.port}`);
      const timer = setTimeout(() => { ws.close(); fail(new Error(`the renderer did not answer the ${what} in 5 minutes`)); }, 300_000);
      ws.onopen = () => ws.send(JSON.stringify({ ...msg, token: s.token, seq: 1 }));
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m.seq !== 1) return;
        clearTimeout(timer);
        ws.close();
        if (m.type === 'settled') done(m);
        else fail(new Error(m.message ?? `the renderer answered ${m.type}`));
      };
      ws.onerror = () => { clearTimeout(timer); fail(new Error('could not reach the renderer')); };
    });
  }

  /** Asks a running renderer to keep its app's data as snapshot [name] (with its token). */
  const saveSnapshot = (s, name) => askRenderer(s, { type: 'snapshot', name }, 'snapshot').then((m) => m.snapshot);

  /** The lab port a renderer announced, or null (no lab, or not listening yet). */
  const labPort = (s) => {
    if (!s.labFile || s.status !== 'ready') return null;
    try { return Number(readFileSync(s.labFile, 'utf8').trim()) || null; } catch { return null; }
  };

  /** Every app, with its snapshots; then a row per renderer (an app's, or an app's from a snapshot). */
  const status = () => {
    const all = known();
    return [...all.values()].map((a) => {
      const instances = [...running.values()].filter((s) => s.entry.id === a.id);
      const plain = running.get(a.id);
      return {
        id: a.id, aliases: a.aliases ?? [], script: a.script, status: plain?.status ?? 'stopped', port: plain?.status === 'ready' ? plain.port : null,
        connections: plain?.connections ?? 0, restarts: plain?.restarts ?? 0, error: plain?.error ?? null, warm: warm.includes(a.id),
        snapshots: snapshotsOf(a.id, snapshots), lab: hasLab(a),
        renderers: instances.map((s) => ({
          key: s.key, snapshot: s.snapshot ?? null, spare: !!s.spare, session: s.session ?? null, lab: labPort(s), status: s.spare && s.waitingSpare ? 'waiting' : s.status, port: s.status === 'ready' || s.waitingSpare ? s.port : null,
          connections: s.connections, restarts: s.restarts, error: s.error ?? null,
        })),
      };
    });
  };

  const httpAnswer = (sock, code, body, headers = '') => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const type = typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json';
    sock.end(`HTTP/1.1 ${code} ${code === 200 ? 'OK' : code === 404 ? 'Not Found' : code === 403 ? 'Forbidden' : code === 400 ? 'Bad Request' : 'Service Unavailable'}\r\ncontent-type: ${type}\r\ncontent-length: ${Buffer.byteLength(text)}\r\n${headers}connection: close\r\n\r\n${text}`);
  };

  // An app's RECIPES, as its project declares them (`motu renderer recipes`, run there: the project's own
  // config), for a page's Lab panel — which verbs each relies on, never their params. Kept a few seconds.
  const recipesSeen = new Map();
  const recipesOf = (entry) => {
    const had = recipesSeen.get(entry.id);
    if (had && Date.now() - had.at < 5000) return had.answer;
    const answer = new Promise((done) => {
      const child = spawn(process.execPath, [CLI, 'renderer', 'recipes', '--json'], { cwd: entry.project, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('close', (code) => {
        try { done(code === 0 ? JSON.parse(out.trim().split('\n').pop()) : { error: err.trim().split('\n').pop() || `exit ${code}` }); }
        catch { done({ error: 'the project answered no recipes' }); }
      });
    });
    recipesSeen.set(entry.id, { at: Date.now(), answer });
    return answer;
  };
  /** CORS for a page's own reads (its Lab panel): the origins its renderers accept, and this computer's. */
  const corsFor = (origin) => origin && (origins.includes(origin) || origins.includes('*') || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    ? `access-control-allow-origin: ${origin}\r\nvary: origin\r\n` : '';

  /** The page's socket and its renderer's, ended together; the renderer's count of pages kept. */
  function join(client, upstream, s) {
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
  }

  /**
   * A page whose renderer is not ready: the hub completes its WebSocket handshake itself (no extension,
   * so the frames that follow are plain ones either side understands), says each step of the start as a
   * `booting` message, keeps what the page sends meanwhile, and once the renderer is ready makes its own
   * handshake with it (the page's request, its own key) and joins the two sockets: from then on the page
   * talks to its renderer as if it had connected to it.
   */
  async function waitWithPage(client, head, end, lines, key, entry, snapshot, s) {
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    client.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const tell = (o) => { if (!client.destroyed) client.write(serverText(JSON.stringify({ type: 'booting', ...o }))); };
    // Started (or joined) first: a new start forgets the last one's steps, which this page must not hear.
    const ready = ensureState(s);
    for (const o of s.steps) tell(o);
    s.watchers.add(tell);
    s.connections++;
    clearTimeout(s.idleTimer);
    wantSpare(entry);
    let gone = false;
    client.once('close', () => { gone = true; });
    const fail = (why) => {
      tell({ failed: why });
      if (!client.destroyed) client.end(serverClose(1011, why));
      s.connections--;
      idle(s);
    };
    let port;
    try {
      port = await ready;
    } catch (err) {
      s.watchers.delete(tell);
      return fail(err.message);
    }
    s.watchers.delete(tell);
    if (gone || client.destroyed) { s.connections--; idle(s); return; }
    const upstream = connect({ port, host: '127.0.0.1' });
    let reply = Buffer.alloc(0);
    const onReply = (chunk) => {
      reply = Buffer.concat([reply, chunk]);
      const at = reply.indexOf('\r\n\r\n');
      if (at < 0) return;
      upstream.off('data', onReply);
      const status = reply.subarray(0, reply.indexOf('\r\n')).toString('latin1');
      if (!/^HTTP\/1\.1 101/.test(status)) {
        upstream.destroy();
        return fail(`the renderer refused this page: ${reply.subarray(at + 4).toString().trim() || status}`);
      }
      const rest = reply.subarray(at + 4);
      if (rest.length) client.write(rest);
      const early = head.subarray(end + 4);
      if (early.length) upstream.write(early);
      client.pipe(upstream);
      upstream.pipe(client);
      client.resume();
      // Counted already: the join's close gives it back.
      join(client, upstream, s);
    };
    upstream.on('data', onReply);
    upstream.once('error', (err) => { if (reply.indexOf('\r\n\r\n') < 0) fail(`could not reach the renderer: ${err.message}`); });
    upstream.once('connect', () => {
      const own = randomBytes(16).toString('base64');
      const request = lines.filter((l) => !/^sec-websocket-(key|extensions):/i.test(l));
      upstream.write(`${[...request, `Sec-WebSocket-Key: ${own}`].join('\r\n')}\r\n\r\n`);
    });
  }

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
        const session = url.searchParams.get('session') || undefined;
        if (method === 'POST' && url.pathname === '/__hub/start') {
          // With `session`: a renderer of that session's own (a recipe's run), as a page's would be.
          const problem = snapshotProblem(entry, snapshot);
          if (problem) return httpAnswer(client, 404, { error: problem });
          const s = instanceFor(entry, snapshot, session);
          if (url.searchParams.get('hold')) s.held = true;
          try {
            const port = await ensureState(s);
            // The lab listens a moment after the renderer is ready (its first loop turn): waited for, briefly.
            for (let i = 0; s.labFile && !labPort(s) && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
            return httpAnswer(client, 200, { ok: true, app: entry.id, snapshot: snapshot ?? null, port, key: s.key, lab: labPort(s) });
          } catch (err) { return httpAnswer(client, err.notFound ? 404 : 503, { error: err.message }); }
        }
        if (method === 'GET' && url.pathname === '/__hub/recipes') {
          const origin = lines.find((l) => /^origin:/i.test(l))?.replace(/^origin:\s*/i, '');
          const answer = await recipesOf(entry);
          return httpAnswer(client, answer.error ? 503 : 200, { app: entry.id, ...answer }, corsFor(origin));
        }
        if (method === 'POST' && url.pathname === '/__hub/play') {
          // PLAY A RECIPE ON A PAGE'S PHONE: its session's renderer, through that renderer's lab. The params
          // are read here, in the app's project, and never sent to the page (they can be local paths).
          const origin = lines.find((l) => /^origin:/i.test(l))?.replace(/^origin:\s*/i, '');
          const cors = corsFor(origin);
          const name = url.searchParams.get('recipe') ?? '';
          const s = session ? instancesOf(entry.id, snapshot).find((r) => r.status === 'ready' && r.session === session) : null;
          if (!s) return httpAnswer(client, 404, { ok: false, error: `no phone of this page is running (${keyOf(entry.id, snapshot)}${session ? `, session ${session}` : ', no session named'})` }, cors);
          const lab = labPort(s);
          if (!lab) return httpAnswer(client, 409, { ok: false, error: hasLab(entry) ? 'its renderer has no lab yet: it was started before the app had one — Relaunch' : `${entry.id} declares no lab: a recipe is played through the app's lab (motu/android/lab/MotuAppLab.kt)` }, cors);
          const full = await new Promise((done) => {
            const child = spawn(process.execPath, [CLI, 'renderer', 'recipes', '--json', '--full'], { cwd: entry.project, stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '';
            child.stdout.on('data', (d) => (out += d));
            child.on('close', () => { try { done(JSON.parse(out.trim().split('\n').pop()).recipes ?? []); } catch { done([]); } });
          });
          const recipe = full.find((r) => r.name === name);
          if (!recipe) return httpAnswer(client, 404, { ok: false, error: `no recipe "${name}" in ${entry.id}'s project (recipes: ${full.map((r) => r.name).join(', ') || 'none'})` }, cors);
          try {
            const { playOnLab, recipeFailure } = await import('./recipes.mjs');
            const report = await playOnLab(lab, recipe);
            const failed = recipeFailure({ report });
            return httpAnswer(client, 200, { ok: !failed, ...(failed ? { error: failed.why } : {}) }, cors);
          } catch (err) { return httpAnswer(client, 200, { ok: false, error: err.message }, cors); }
        }
        if (method === 'POST' && url.pathname === '/__hub/fingerprint') {
          const s = instancesOf(entry.id, snapshot).find((r) => r.status === 'ready' && (!session || r.session === session));
          if (!s) return httpAnswer(client, 404, { error: `${keyOf(entry.id, snapshot)}${session ? ` (session ${session})` : ''} is not running` });
          try { return httpAnswer(client, 200, { ok: true, app: entry.id, fingerprint: (await askRenderer(s, { type: 'fingerprint' }, 'fingerprint')).fingerprint }); }
          catch (err) { return httpAnswer(client, 400, { error: err.message }); }
        }
        if (method === 'POST' && url.pathname === '/__hub/stop') {
          const stopped = await Promise.all(instancesOf(entry.id, snapshot).filter((r) => !session || r.session === session).map((r) => stop(r.key)));
          return httpAnswer(client, 200, { ok: true, app: entry.id, stopped: stopped.some(Boolean) });
        }
        if (method === 'POST' && url.pathname === '/__hub/snapshot') {
          // The session's, when named; else the one a page is on (the latest started), else any running.
          const s = instancesOf(entry.id, snapshot).filter((r) => r.status === 'ready' && (!session || r.session === session))
            .sort((a, b) => (b.connections > 0) - (a.connections > 0) || b.startedAt - a.startedAt)[0];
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
      const problem = snapshotProblem(entry, snapshot);
      if (problem) return httpAnswer(client, 404, `${problem}\n`);
      const s = instanceFor(entry, snapshot, url.searchParams.get('session') || undefined);
      const key = header(lines, 'sec-websocket-key');
      // A renderer NOT READY: the page is answered by the hub, which says where the start is (`booting`)
      // until the renderer is ready, then joins the page to it. A ready one is joined at once.
      if (s.status !== 'ready' && key) return void waitWithPage(client, head, end, lines, key, entry, snapshot, s);
      let port;
      try {
        port = await ensureState(s);
      } catch (err) {
        return httpAnswer(client, err.notFound ? 404 : 503, `${err.message}\n`);
      }
      if (client.destroyed) return;
      s.connections++;
      clearTimeout(s.idleTimer);
      wantSpare(entry);
      const upstream = connect({ port, host: '127.0.0.1' }, () => {
        upstream.write(head);
        client.pipe(upstream);
        upstream.pipe(client);
        client.resume();
      });
      join(client, upstream, s);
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
      closing = true;
      for (const t of spareIdle.values()) clearTimeout(t);
      server.close();
      await Promise.all([...running.keys()].map((id) => stop(id, 'hub closing')));
    },
  };
}

/** A request header's value (case aside), or undefined. */
function header(lines, name) {
  const line = lines.find((l) => l.toLowerCase().startsWith(`${name}:`));
  return line?.slice(name.length + 1).trim();
}

/** A server-to-client WebSocket text frame (unmasked, as a server's are). */
function serverText(text) {
  const data = Buffer.from(text);
  const len = data.length;
  const header = len < 126 ? Buffer.from([0x81, len])
    : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255])
    : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
  return Buffer.concat([header, data]);
}

/** A server's close frame: [code] and a reason (cut to what a control frame holds). */
function serverClose(code, reason) {
  let why = Buffer.from(reason);
  if (why.length > 120) why = why.subarray(0, 120);
  const body = Buffer.concat([Buffer.from([code >> 8, code & 255]), why]);
  return Buffer.concat([Buffer.from([0x88, body.length]), body]);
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

/**
 * Asks the hub on [port] for a renderer of [app] from [snapshot] of the [session]'s own; resolves with
 * { port, key, lab } once it is ready (`lab`: its lab's port, or null when the app has none).
 */
export async function hubStartSession(port, app, { snapshot, session, hold = false, timeoutMs = 20 * 60_000 } = {}) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/start?${query(app, snapshot)}${session ? `&session=${encodeURIComponent(session)}` : ''}${hold ? '&hold=1' : ''}`, { method: 'POST', signal: AbortSignal.timeout(timeoutMs) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? `the hub answered ${r.status}`), { status: r.status });
  return body;
}

/** What the app's data of a running renderer is now (AppData.fingerprint), by snapshot and session. */
export async function hubFingerprint(port, app, { snapshot, session } = {}) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/fingerprint?${query(app, snapshot)}${session ? `&session=${encodeURIComponent(session)}` : ''}`, { method: 'POST', signal: AbortSignal.timeout(6 * 60_000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `the hub answered ${r.status}`);
  return body.fingerprint;
}

/** Keeps the data of a session's renderer as snapshot [name]. */
export async function hubSnapshotSession(port, app, name, { from, session } = {}) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/snapshot?${query(app, from)}&name=${encodeURIComponent(name)}${session ? `&session=${encodeURIComponent(session)}` : ''}`, { method: 'POST', signal: AbortSignal.timeout(6 * 60_000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `the hub answered ${r.status}`);
  return body.snapshot;
}

/** Stops a session's renderer of [app] (from [snapshot]). */
export async function hubStopSession(port, app, { snapshot, session } = {}) {
  const r = await fetch(`http://127.0.0.1:${port}/__hub/stop?${query(app, snapshot)}${session ? `&session=${encodeURIComponent(session)}` : ''}`, { method: 'POST', signal: AbortSignal.timeout(60_000) });
  return r.ok;
}
