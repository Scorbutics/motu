// `motu renderer` — this project's native renderer on THIS computer, for the lagoon to use: a lagoon
// served from the project finds it on port 8787 by itself, and a published one offers it on the
// phone's bezel as "This computer". Run as `npx @motujs/cli renderer` by someone who has the project
// but not motu installed.
//
// Port 8787 is a renderer HUB (lib/renderer-hub.mjs), not one renderer: every project's `motu renderer`
// joins the hub already there, or starts one, and each app's renderer runs on a port the hub picks.
// `motu renderer hub [<project>…]` runs it for a machine that serves lagoons; `status` and `stop` ask it.
//
// What starts it is declared, not guessed: lagoon.config.json's `native.renderer`, a script relative to
// that file (an Android app: its motu/android/run-renderer.sh, which runs @motujs/android's). It is given MOTU_RENDERER_PORT and
// MOTU_RENDERER_ORIGINS: a renderer on a person's computer is reachable by every site their browser
// opens, so only the lagoon hosts this machine knows (~/.config/motu/host.json, $MOTU_HOST_URL,
// --origin) and pages on localhost may drive it.
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, resolve } from 'node:path';
import { paths, color } from '../lib/util.mjs';
import { loadHostConfig } from '../lib/remote.mjs';
import { hubAt, hubSnapshot, hubStart, hubStop, projectApp, register, registryFile, snapshotRoot, startHub } from '../lib/renderer-hub.mjs';

export const PORT = Number(process.env.MOTU_RENDERER_PORT) || 8787; // the page looks on 8787: another port is for tests

/** The renderer script this project declares (lagoon.config.json `native.renderer`), or null. */
export function declaredRenderer() {
  const file = resolve(paths.lagoonDir, 'lagoon.config.json');
  if (!existsSync(file)) return null;
  try {
    const script = JSON.parse(readFileSync(file, 'utf8'))?.native?.renderer;
    return typeof script === 'string' && script ? resolve(paths.lagoonDir, script) : null;
  } catch {
    return null;
  }
}

/** Something already listens on [port] on this machine. */
export function listening(port = PORT) {
  return new Promise((done) => {
    const s = connect({ port, host: '127.0.0.1' });
    s.once('connect', () => { s.destroy(); done(true); });
    s.once('error', () => done(false));
  });
}

/**
 * Which app the renderer on [port] runs (its Android package), asked as a page asks: null when nothing
 * answers, '' when it answers without saying (a renderer from before it said).
 */
export function rendererApp(port = PORT, timeoutMs = 5000) {
  return new Promise((done) => {
    let ws;
    const end = (v) => { clearTimeout(timer); try { ws?.close(); } catch { /* gone */ } done(v); };
    const timer = setTimeout(() => end(null), timeoutMs);
    try {
      ws = new WebSocket(`ws://127.0.0.1:${port}`);
    } catch {
      return end(null);
    }
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', seq: 1 }));
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data));
        if (m.type === 'ready') end(m.app ?? '');
      } catch { /* not the answer */ }
    };
    ws.onerror = () => end(null);
  });
}

/**
 * The renderer on this computer runs ANOTHER app than this project's: what to say, or null. Two
 * projects' renderers both want 8787, and the page refuses the other's — say so where it is started.
 */
export async function otherAppOnPort(port = PORT) {
  const { nativeAppId } = await import('../lib/native-inputs.mjs');
  const mine = nativeAppId(paths.lagoonDir);
  if (!mine) return null;
  const runs = await rendererApp(port);
  if (!runs || runs === mine) return null;
  return `the renderer on this computer (port ${port}) runs ${runs}, not this project's ${mine} — stop it, then start this one (motu renderer)`;
}

/** The pages that may drive it: localhost, the lagoon host(s) this machine publishes to, and --origin. */
export function rendererOrigins(extra = []) {
  const origins = new Set(['localhost']);
  for (const url of [process.env.MOTU_HOST_URL, loadHostConfig().url, ...extra]) {
    if (!url) continue;
    try { origins.add(new URL(url).origin); } catch { /* not a URL: ignored */ }
  }
  return [...origins];
}

/** This project's motu folder (where motu.config.json is), found from its lagoon folder. */
function projectDir() {
  let dir = paths.lagoonDir;
  while (dir !== dirname(dir)) {
    if (existsSync(resolve(dir, 'motu.config.json'))) return dir;
    dir = dirname(dir);
  }
  return process.cwd();
}

/** This project's app as the hub knows it ({ id, script, aliases }), written into the registry. */
export async function registerThisProject() {
  const app = await projectApp(projectDir());
  if (!app) throw new Error('no renderer declared: add "native": { "renderer": "<script>" } to lagoon.config.json');
  if (!existsSync(app.script)) throw new Error(`the declared renderer ${app.script} does not exist`);
  register(app);
  return app;
}

/**
 * This project's renderer, ready behind the hub on PORT: through the hub already running there, or a
 * hub started in THIS process (it lives as long as the caller: `motu renderer`, `lagoon serve`). Resolves
 * with { app, hub } once the renderer is ready — `hub` is the in-process hub, or null when another
 * process runs it — or with null when PORT is held by a single renderer from before the hub.
 */
export async function startRenderer({ origins = rendererOrigins(), onLine = () => {}, onEvent = () => {} } = {}) {
  const app = await registerThisProject();
  if (await hubAt(PORT)) {
    await hubStart(PORT, app.id);
    return { app, hub: null };
  }
  if (await listening()) return null;
  // This project's app is the reason this hub exists: kept warm. Others that join it idle out.
  const hub = startHub({ port: PORT, origins, warm: [app.id], onLine: (_, line) => onLine(line), onEvent });
  await hub.listening;
  await hub.start(app.id);
  return { app, hub };
}

/**
 * Is a renderer for THIS project reachable on PORT? null when it is (a hub serving it: started now if it
 * was not), else what to say. The checks call it before driving a page.
 */
export async function rendererFor({ onStart = () => {} } = {}) {
  if (await hubAt(PORT)) {
    let app;
    try { app = await registerThisProject(); } catch (err) { return err.message; }
    onStart(app);
    try { await hubStart(PORT, app.id); } catch (err) { return `the hub on port ${PORT} could not start ${app.id}'s renderer: ${err.message}`; }
    return null;
  }
  if (!(await listening())) return `no renderer answers on this computer's port ${PORT}${process.env.MOTU_RENDERER_PORT ? ' (MOTU_RENDERER_PORT)' : ''} — start this project's (motu renderer), then run again`;
  return otherAppOnPort();
}

async function hubStatusCommand() {
  const hub = await hubAt(PORT);
  if (!hub) {
    console.log((await listening()) ? `port ${PORT} is held by a single renderer, not a hub` : `no hub on port ${PORT}`);
    process.exit(1);
  }
  console.log(`${color.bold('renderer hub')} on port ${hub.port}${color.dim(` · snapshots in ${snapshotRoot()}`)}`);
  for (const a of hub.apps) {
    console.log(`  ${color.bold(a.id)}${a.aliases.length ? color.dim(` (${a.aliases.join(', ')})`) : ''}${a.warm ? color.dim(' · warm') : ''}`
      // What `reach` kept (<name>.reached) is its proof, not a state of its own: counted, not listed.
      + color.dim(` · snapshots: ${a.snapshots.filter((n) => !n.endsWith('.reached')).join(', ') || 'none'}${a.snapshots.some((n) => n.endsWith('.reached')) ? ` (+ ${a.snapshots.filter((n) => n.endsWith('.reached')).length} reached by \`reach\`)` : ''}`));
    if (!a.renderers.length) console.log(color.dim('    no renderer running'));
    for (const r of a.renderers) {
      const where = r.status === 'ready' ? `ready on :${r.port}, ${r.connections} connection(s)` : r.status;
      console.log(`    ${r.spare ? 'spare' : r.snapshot ? `from ${r.snapshot}` : 'fresh'} — ${where}${r.restarts ? color.dim(` · ${r.restarts} restart(s)`) : ''}`);
      if (r.error && r.status !== 'ready') console.log(color.dim(`      ${r.error.split('\n')[0]}`));
    }
  }
  if (!hub.apps.length) console.log(color.dim(`  no apps yet: run \`motu renderer\` in a project (registry: ${registryFile()})`));
}

/** `motu renderer hub [<project>…]`: the hub in the foreground, for a machine that serves lagoons. */
async function hubCommand(argv) {
  const extra = [].concat(argv.origin ?? []).filter((o) => typeof o === 'string');
  const apps = [];
  for (const dir of argv._.slice(1)) {
    const app = await projectApp(dir);
    if (!app) { console.error(color.red(`✗ ${dir}: declares no renderer (lagoon.config.json native.renderer)`)); process.exit(1); }
    apps.push(app);
  }
  const list = (v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const idleS = argv.idle === undefined ? 60 : Number(argv.idle); // seconds with no page connected
  const hub = startHub({
    port: PORT, host: typeof argv.host === 'string' ? argv.host : '127.0.0.1', apps, origins: rendererOrigins(extra),
    idleMs: Number.isFinite(idleS) ? idleS * 1000 : 0, warm: list(argv.warm), defaultApp: typeof argv.default === 'string' ? argv.default : undefined,
    publicMode: !!argv.public, spares: argv.spare !== false,
    onLine: (id, line) => argv.verbose && console.log(color.dim(`  ${id} │ ${line}`)),
    onEvent: (e) => console.log(color.dim(`  ${new Date().toISOString().slice(11, 19)} ${e.app}: ${e.event}${e.port ? ` :${e.port}` : ''}${e.ms ? ` in ${(e.ms / 1000).toFixed(1)}s` : ''}${e.why ? ` (${e.why})` : ''}${e.code != null ? ` (${e.code})` : ''}`)),
  });
  try { await hub.listening; } catch (err) {
    console.error(color.red(`✗ port ${PORT}: ${err.message}`));
    process.exit(1);
  }
  console.log(color.green('✓') + ` renderer hub on ${typeof argv.host === 'string' ? argv.host : '127.0.0.1'}:${PORT}${argv.public ? ' (public renderers)' : ''} — each app's renderer starts on its first connection`);
  for (const a of hub.status()) console.log(color.dim(`  serves ${a.id}${a.aliases.length ? ` (${a.aliases.join(', ')})` : ''}`));
  const close = async () => { console.log(color.dim('  stopping every renderer…')); await hub.close(); process.exit(0); };
  process.on('SIGINT', close);
  process.on('SIGTERM', close);
}

export async function rendererCommand(argv) {
  const verb = argv._[0];
  if (verb === 'hub') return hubCommand(argv);
  if (verb === 'status') return hubStatusCommand();
  if (verb === 'reach') return (await import('./renderer-states.mjs')).reachCommand(argv);
  if (verb === 'states') return (await import('./renderer-states.mjs')).statesCommand(argv);
  if (verb === 'recipes') return (await import('./renderer-states.mjs')).recipesCommand(argv);
  if (verb === 'snapshot' && argv.recipe) {
    if (!argv._[1]) { console.error(color.red('✗ usage: motu renderer snapshot <name> --recipe')); process.exit(1); }
    return (await import('./renderer-states.mjs')).snapshotByRecipe(String(argv._[1]));
  }
  if (verb === 'snapshot') {
    // The app data of the renderer running this project's app (or --app's; --from: the one started from
    // that snapshot), kept as a starting state: a page asks for it with nativeApp({ snapshot }).
    const name = argv._[1];
    const app = typeof argv.app === 'string' ? argv.app : (await registerThisProject().catch(() => null))?.id;
    const from = typeof argv.from === 'string' ? argv.from : undefined;
    if (!name || !app) { console.error(color.red('✗ usage: motu renderer snapshot <name> [--app <id>] [--from <snapshot>]')); process.exit(1); }
    if (!(await hubAt(PORT))) { console.error(color.red(`✗ no hub on port ${PORT}: snapshots are taken through it (motu renderer)`)); process.exit(1); }
    try {
      const kept = await hubSnapshot(PORT, app, name, from);
      console.log(color.green('✓') + ` ${app}: snapshot "${kept.name}" — ${kept.files} file(s), ${(kept.bytes / 1048576).toFixed(1)} MB`);
      if (kept.activities?.length) console.log(color.dim(`  the app opens on ${kept.activities.join(' > ')}, as it was left`));
      console.log(color.dim(`  ${kept.path}`));
      console.log(color.dim(`  a page starts from it with nativeApp({ platform, snapshot: '${kept.name}' })`));
    } catch (err) {
      console.error(color.red(`✗ ${err.message}`));
      process.exit(1);
    }
    return;
  }
  if (verb === 'stop') {
    const app = argv._[1] ?? (await registerThisProject().catch(() => null))?.id;
    if (!app || !(await hubAt(PORT))) { console.error(color.red(`✗ ${app ? `no hub on port ${PORT}` : 'name the app: motu renderer stop <id>'}`)); process.exit(1); }
    console.log((await hubStop(PORT, app)) ? `${app}: stopped` : `${app}: was not running`);
    return;
  }
  const extra = [].concat(argv.origin ?? []).filter((o) => typeof o === 'string');
  const origins = rendererOrigins(extra);
  if ((await listening()) && !(await hubAt(PORT))) {
    const other = await otherAppOnPort();
    if (other) {
      console.error(color.red(`✗ ${other}`));
      process.exit(1);
    }
    console.log(color.green('✓') + ` a renderer is already running on this computer (port ${PORT})`);
    return;
  }
  console.log(color.dim(`starting this project's renderer behind the hub on 127.0.0.1:${PORT} — the first start builds it, which takes a while`));
  console.log(color.dim(`pages allowed to drive it: ${origins.join(', ')}`));
  let started;
  try {
    started = await startRenderer({
      origins,
      onLine: argv.verbose ? (l) => console.log(color.dim(`  ${l}`)) : undefined,
      onEvent: (e) => e.event === 'exited' && console.log(color.yellow(`  ${e.app}: the renderer exited (${e.code}); the next connection starts it again`)),
    });
  } catch (err) {
    console.error(color.red(`✗ ${err.message}`));
    process.exit(1);
  }
  // Said in the renderer's own words too, for whoever waits on its output (CI).
  console.log(`MOTU_RENDERER_READY port=${PORT} app=${started.app.id}`);
  if (!started.hub) {
    console.log(color.green('✓') + ` ${started.app.id}'s renderer is ready behind the hub already running on port ${PORT} (motu renderer status)`);
    return;
  }
  console.log(color.green('✓') + ' the renderer is ready. A lagoon served from this project uses it by itself; a published one offers it');
  console.log('  on the phone\'s bezel as "This computer". Other projects\' `motu renderer` join this hub. Ctrl-C stops them all.');
  const close = async () => { await started.hub.close(); process.exit(0); };
  process.on('SIGINT', close);
  process.on('SIGTERM', close);
}
