// `motu lagoon tether` — lend THIS machine's renderer to a private lagoon, for a while.
//
// A published lagoon is sealed: it runs with nothing behind it. This opens its other address,
// `<host>/<repo>/tethered/<slug>`, where the same lagoon's app runs on this machine and is driven from
// there. It is started by hand, says how long it lasts, and is over when this command is.
//
// This machine DIALS the host and nothing here listens: one connection that says when a viewer comes, and
// one per viewer, joined to the renderer's port on this computer's loopback and to nothing else.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect } from 'node:net';
import { hostname } from 'node:os';
import { gitIdentity, loadHostConfig } from '../lib/remote.mjs';
import { REPO_ROOT, color, paths } from '../lib/util.mjs';

const PROTOCOL = 'motu-tether';

/** Ask [url] to become a plain connection. Resolves `{ socket, head }`; rejects with the host's own words. */
export function dial(url, token) {
  return new Promise((resolve, reject) => {
    const ask = new URL(url).protocol === 'https:' ? httpsRequest : httpRequest;
    const req = ask(url, { headers: { connection: 'Upgrade', upgrade: PROTOCOL, ...(token ? { authorization: `Bearer ${token}` } : {}) }, timeout: 15_000 });
    req.on('upgrade', (_res, socket, head) => { socket.setTimeout(0); resolve({ socket, head }); });
    req.on('response', (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        let said = null;
        try { said = JSON.parse(body).error; } catch { /* not ours */ }
        reject(Object.assign(new Error(said ?? `the host answered ${res.statusCode}: one from before tethered lagoons? Update it`), { status: res.statusCode }));
      });
    });
    req.on('timeout', () => req.destroy(new Error('the host did not answer')));
    req.on('error', reject);
    req.end();
  });
}

const reaches = (port) => new Promise((done) => {
  const s = connect({ port, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); done(true); });
  s.once('error', () => done(false));
});

/**
 * Hold a tether. Resolves once the host took it, with `{ closed, close }`: `closed` resolves when it is over.
 */
export async function openTether({ base, token, repo, slug, minutes, port, machine = hostname(), silentMs = 60_000, onViewer = () => {} }) {
  const q = new URLSearchParams({ repo, slug, minutes: String(minutes), machine });
  const { socket: control, head } = await dial(`${base}/api/tether?${q}`, token);
  const open = new Set([control]);
  let heard = Date.now();
  const watch = setInterval(() => { if (Date.now() - heard > silentMs) control.destroy(); }, Math.min(silentMs / 2, 10_000));

  async function viewer(id) {
    const { socket, head: first } = await dial(`${base}/api/tether/dial?id=${encodeURIComponent(id)}`, token);
    const renderer = connect({ port, host: '127.0.0.1' });
    for (const s of [socket, renderer]) {
      open.add(s);
      s.on('error', () => s.destroy());
      s.on('close', () => { open.delete(s); socket.destroy(); renderer.destroy(); });
    }
    if (first.length) renderer.write(first);
    socket.pipe(renderer);
    renderer.pipe(socket);
    onViewer();
  }

  let text = '';
  const read = (chunk) => {
    heard = Date.now();
    text += chunk;
    for (let at; (at = text.indexOf('\n')) >= 0; text = text.slice(at + 1)) {
      let said;
      try { said = JSON.parse(text.slice(0, at)); } catch { continue; }
      if (said.ping) control.write('{"pong":1}\n');
      if (typeof said.dial === 'string') viewer(said.dial).catch(() => { /* the viewer is told by the host */ });
    }
  };
  if (head.length) read(head);
  control.on('data', read);
  control.on('error', () => control.destroy());
  const closed = new Promise((done) => control.on('close', () => { clearInterval(watch); for (const s of open) s.destroy(); done(); }));
  return { closed, close: () => control.destroy() };
}

/** Exit code: 0 it lasted its time or was stopped here, 1 refused, 2 could not be held. */
export async function lagoonTetherCommand(argv) {
  const cfg = loadHostConfig();
  const base = String((typeof argv.remote === 'string' && argv.remote) || process.env.MOTU_HOST_URL || cfg.url || '').replace(/\/+$/, '');
  const fail = (code, message) => { console.error(color.red(`✗ ${message}`)); return code; };
  if (!/^https?:\/\//.test(base)) return fail(2, 'no lagoon host: pass --remote <url>, set MOTU_HOST_URL, or put {"url","token"} in ~/.config/motu/host.json');
  const token = (typeof argv.token === 'string' && argv.token) || process.env.MOTU_HOST_TOKEN || cfg.token || null;
  const repo = (typeof argv.repo === 'string' && argv.repo) || paths.publishAs?.repo || gitIdentity(REPO_ROOT).repo;
  if (!repo) return fail(1, 'which repo? pass --repo <owner/name>');
  const slug = String(argv._?.[0] ?? paths.publishAs?.slug ?? 'all');
  const minutes = Number(argv.minutes ?? 60);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480) return fail(1, `--minutes wants 1 to 480, got "${argv.minutes}"`);
  const port = Number(argv.port ?? process.env.MOTU_RENDERER_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fail(1, `--port wants a port number, got "${argv.port}"`);
  if (!(await reaches(port))) return fail(2, `no renderer answers on this computer's port ${port}: start one that others may use first — motu renderer hub --public`);

  let tether;
  try {
    tether = await openTether({ base, token, repo, slug, minutes, port, onViewer: () => console.log(color.dim(`  ${new Date().toTimeString().slice(0, 8)}  a viewer connected`)) });
  } catch (err) {
    return fail(err.status && err.status < 500 ? 1 : 2, err.message);
  }
  const until = Date.now() + minutes * 60_000;
  console.log(`${color.green('✓')} ${color.bold(`${repo} ${slug}`)} is tethered to this machine until ${new Date(until).toTimeString().slice(0, 5)}`);
  console.log(`  ${base}/${repo}/tethered/${slug}`);
  console.log(color.dim('  Whoever holds the repo\'s control link drives an app running HERE. It is over when this command is: Ctrl-C.'));
  let stopped = false;
  const stop = () => { stopped = true; tether.close(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await tether.closed;
  if (stopped || Date.now() >= until - 2000) { console.log('no longer tethered'); return 0; }
  return fail(2, 'the host closed the tether, or the connection was lost');
}
