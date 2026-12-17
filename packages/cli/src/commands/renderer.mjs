// `motu renderer` — this project's native renderer on THIS computer, for the lagoon to use: a lagoon
// served from the project finds it on port 8787 by itself, and a published one offers it on the
// phone's bezel as "This computer". Run as `npx @motujs/cli renderer` by someone who has the project
// but not motu installed.
//
// What starts it is declared, not guessed: lagoon.config.json's `native.renderer`, a script relative to
// that file (an Android app: its motu/android/run-renderer.sh, which runs @motujs/android's). It is given MOTU_RENDERER_PORT and
// MOTU_RENDERER_ORIGINS: a renderer on a person's computer is reachable by every site their browser
// opens, so only the lagoon hosts this machine knows (~/.config/motu/host.json, $MOTU_HOST_URL,
// --origin) and pages on localhost may drive it.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { paths, color } from '../lib/util.mjs';
import { loadHostConfig } from '../lib/remote.mjs';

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

/**
 * Start the declared renderer and resolve once it accepts connections (MOTU_RENDERER_READY), or with
 * null when another process already holds the port. `onLine` receives its output.
 */
export async function startRenderer({ origins = rendererOrigins(), onLine = () => {}, detached = false } = {}) {
  const script = declaredRenderer();
  if (!script) throw new Error('no renderer declared: add "native": { "renderer": "<script>" } to lagoon.config.json');
  if (!existsSync(script)) throw new Error(`the declared renderer ${script} does not exist`);
  if (await listening()) return null;
  const child = spawn(script, [], {
    env: { ...process.env, MOTU_RENDERER_PORT: String(PORT), MOTU_RENDERER_ORIGINS: origins.join(',') },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached,
  });
  await new Promise((ready, failed) => {
    let said = '';
    const read = (chunk) => {
      const text = chunk.toString();
      for (const line of text.split('\n')) if (line.trim()) onLine(line);
      said = (said + text).slice(-4000);
      if (said.includes('MOTU_RENDERER_READY')) ready();
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', (code) => failed(new Error(`the renderer exited (${code}) before it was ready:\n${said.trim().split('\n').slice(-15).join('\n')}`)));
  });
  return child;
}

export async function rendererCommand(argv) {
  const extra = [].concat(argv.origin ?? []).filter((o) => typeof o === 'string');
  const origins = rendererOrigins(extra);
  if (await listening()) {
    const other = await otherAppOnPort();
    if (other) {
      console.error(color.red(`✗ ${other}`));
      process.exit(1);
    }
    console.log(color.green('✓') + ` a renderer is already running on this computer (port ${PORT})`);
    return;
  }
  console.log(color.dim(`starting this project's renderer on 127.0.0.1:${PORT} — the first start builds it, which takes a while`));
  console.log(color.dim(`pages allowed to drive it: ${origins.join(', ')}`));
  let child;
  try {
    child = await startRenderer({ origins, onLine: argv.verbose ? (l) => console.log(color.dim(`  ${l}`)) : undefined });
  } catch (err) {
    console.error(color.red(`✗ ${err.message}`));
    process.exit(1);
  }
  console.log(color.green('✓') + ' the renderer is ready. A lagoon served from this project uses it by itself; a published one offers it');
  console.log('  on the phone\'s bezel as "This computer". Ctrl-C stops it.');
  const stop = () => { child.kill('SIGTERM'); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.stdout.on('data', (c) => argv.verbose && process.stdout.write(c));
  child.stderr.on('data', (c) => /refused a page/.test(c) && process.stderr.write(color.yellow(c.toString())));
  await new Promise((done) => child.once('exit', done));
}
