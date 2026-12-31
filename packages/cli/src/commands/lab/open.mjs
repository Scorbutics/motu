// `motu lab open` — the lab of a product that is up, as a page: its states, what is real around it, the
// knobs of each stand-in beside the calls it received, and every fact, read again as it moves.
//
// `--tether <slug>` also opens it at a private repo's tethered address on the lagoon host, for a while. The
// host serves the page and forwards its two requests; this machine dials out for them (lagoon-tether.mjs), and
// they arrive on a server that listens nowhere.
//
// WITHOUT IT, A TETHERED LAGOON THAT STAYS HOME. It shows what runs on this computer and can change it, so it listens on
// the loopback only, answers to this computer's own names only (a site that points its name at 127.0.0.1 gets
// nothing), and acts only for the page it served (each start has a secret, sent with every request).
import { lookup } from 'node:dns';
import { createServer, get } from 'node:http';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { basename, resolve } from 'node:path';
import { LAB_HEADERS_HERE, labPage } from '@motujs/chrome/lab';
import { checkFlows, checkHealth, flowList, has, plainManifest, runLabFlows, runLabStep, whyDown, LabRefusal, LabUnreachable } from '@motujs/lab';
import { color } from '../../lib/util.mjs';
import { openTether, tetherTarget } from '../lagoon-tether.mjs';

/** A step may wait for the product's own work (`settle`): its own deadline ends it, not this one. */
const STEP_MS = 600_000;
const ACTS = new Set(['enter', 'fire', 'advance', 'reset']);

/** Why a browser would refuse to show `url` in a page of `from`, or null. */
export async function whyNotFramed(url, from, hops = 5) {
  if (!/^http:\/\/(([\w-]+\.)*localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) return 'only an address of this computer can be';
  // A browser takes every name under localhost for this computer; not every system's resolver does.
  const res = await new Promise((done, fail) => get(url, { agent: false, signal: AbortSignal.timeout(20_000), lookup: (_name, o, cb) => lookup('localhost', o, cb) }, done).on('error', fail));
  const { statusCode, headers } = res;
  res.on('error', () => {}).destroy();
  if (statusCode >= 300 && statusCode < 400 && headers.location) return hops ? whyNotFramed(new URL(headers.location, url).href, from, hops - 1) : 'its address only redirects';
  const allowed = headers['content-security-policy']?.match(/(?:^|[;,])\s*frame-ancestors\s+([^;,]*)/i)?.[1].trim().split(/\s+/);
  // Where a policy names the ancestors, a browser ignores the older header.
  if (allowed) {
    const ours = (a) => a === '*' || a === from || a === from.replace(/:\d+$/, ':*') || a === 'http:' || (a === "'self'" && from === new URL(url).origin);
    return allowed.some(ours) ? null : `the product refuses it (frame-ancestors ${allowed.join(' ')})`;
  }
  const old = headers['x-frame-options'];
  return old ? `the product refuses it (X-Frame-Options: ${old})` : null;
}

/** The product's end, opened when first needed and again after it went away. */
function connection(open) {
  let client = null;
  let opening = null;
  return {
    async get() {
      if (client && !client.closed) return client;
      opening ??= (async () => {
        const c = await open();
        await c.describe();
        return c;
      })().finally(() => { opening = null; });
      client = await opening;
      return client;
    },
    close() { client?.close(); client = null; },
  };
}

/**
 * Serve the page. `open()` gives a LabClient; `flows` what a person may replay.
 * @returns {Promise<{ url: string, attach(socket: import('node:net').Socket): void, close(): Promise<void> }>}
 *   `attach`: answer the page's requests on a connection of the caller's, who has checked where it comes from.
 */
export async function serveLab({ open, flows = {}, port = 0 }) {
  const lab = connection(open);
  const secret = randomBytes(24).toString('base64url');
  const list = flowList(flows);

  async function view() {
    const client = await lab.get();
    const manifest = client.manifest;
    const facts = {};
    const [health] = await Promise.all([
      checkHealth(manifest),
      (async () => {
        for (const name of Object.keys(manifest.facts)) {
          try { facts[name] = { value: await client.read(name) }; } catch (e) {
            if (e instanceof LabUnreachable) throw e;
            facts[name] = { error: e.message };
          }
        }
      })(),
    ]);
    return { machine: hostname(), manifest: plainManifest(manifest), flows: list.map((f) => ({ name: f.name, enter: f.enter, steps: f.steps ?? [] })), facts, health };
  }

  /** One step of a saved flow, judged as `lab check` judges it. `at`: 0 enters its state, n is its nth step. */
  async function sail({ flow: name, at }) {
    const client = await lab.get();
    const flow = list.find((f) => f.name === name);
    if (!flow) return { error: `no flow is named "${name}"` };
    const step = at === 0 ? { enter: flow.enter } : flow.steps?.[at - 1];
    if (!step) return { error: `"${name}" has no step ${at}` };
    if (at === 0) {
      const wrong = checkFlows([flow], client.manifest).filter((f) => f.level === 'error');
      if (wrong.length) return { error: `It does not match what the product declares: ${wrong.map((f) => f.message).join('; ')}` };
      if (flow.steps?.some((s) => s.advance !== undefined) && !has(client.manifest, 'advance')) return { error: 'It could not run: it advances, and the product declares no `advance` capability' };
      const down = await whyDown(client.manifest);
      if (down) return { error: `It could not run: the product is ${down}` };
    }
    const { refused, mismatches } = await runLabStep(client, step, { budgetMs: 5000, timeoutMs: STEP_MS });
    if (refused === undefined && !mismatches.length) return { held: true };
    // What stopped it may be an address of the product's that no longer answers: that decides nothing.
    const down = await whyDown(client.manifest);
    if (down) return { error: `It could not run: the product is ${down}` };
    return { error: `It did not hold: ${refused !== undefined ? `the product refused: ${refused}` : mismatches.map((m) => `${m.fact} is ${JSON.stringify(m.actual)}, expected ${JSON.stringify(m.expected)}`).join('; ')}` };
  }

  async function act(step) {
    if (step.flow !== undefined) return sail(step);
    const client = await lab.get();
    if (step.frame !== undefined) {
      if (!Object.hasOwn(client.manifest.facts, step.frame)) return { error: 'the product reports no such fact' };
      try {
        const why = await whyNotFramed(String(await client.read(step.frame)), String(step.from));
        return why ? { error: why } : { ok: true };
      } catch (e) {
        if (e instanceof LabUnreachable) throw e;
        return { error: 'its address does not answer' };
      }
    }
    // A whole flow in one request: a tethered page may be the lagoon host's, older than this command.
    if (step.play !== undefined) {
      const flow = list.find((f) => f.name === step.play);
      if (!flow) return { error: `no flow is named "${step.play}"` };
      // The judge's own run, on this connection: it must not close it, nor reset what a person is looking at
      // more than entering the flow's state does.
      const same = { manifest: client.manifest, close() {} };
      for (const verb of ['enter', 'fire', 'advance']) same[verb] = (...a) => client[verb](...a, { timeoutMs: STEP_MS });
      for (const verb of ['read', 'reset']) same[verb] = (...a) => client[verb](...a);
      const report = await runLabFlows({ open: async () => same, fresh: true, flows: [flow], mutate: false, budgetMs: 5000 });
      const ran = report.flows[0];
      const wrong = ran?.steps.flatMap((s) => [...(s.error ? [`step ${s.step}: ${s.error}`] : []), ...(s.mismatches ?? []).map((m) => `step ${s.step}: ${m.fact ?? ''} expected ${JSON.stringify(m.expected)}, got ${JSON.stringify(m.actual)}`)]) ?? [];
      return { played: ran?.status ?? 'could-not-run', why: [report.error, ran?.error, ...report.static.map((f) => f.message), ...wrong].filter(Boolean) };
    }
    const { verb, name, params } = step;
    if (!ACTS.has(verb)) return { error: `not something this page does: ${verb}` };
    try {
      if (verb === 'enter') await client.enter(name, params ?? {}, { timeoutMs: STEP_MS });
      else if (verb === 'fire') await client.fire(name, params ?? {}, { timeoutMs: STEP_MS });
      else if (verb === 'advance') await client.advance(params?.n ?? 1, { timeoutMs: STEP_MS });
      else await client.reset({ timeoutMs: STEP_MS });
      return { ok: true };
    } catch (e) {
      if (e instanceof LabRefusal) return { error: e.message };
      throw e;
    }
  }

  const say = (res, status, type, body) => { res.writeHead(status, { 'content-type': type, ...LAB_HEADERS_HERE }); res.end(body); };
  const server = createServer((req, res) => {
    const json = (status, body) => say(res, status, 'application/json', JSON.stringify(body));
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return json(403, { error: 'this page is for the computer it runs on' });
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && pathname === '/') return say(res, 200, 'text/html; charset=utf-8', labPage({ at: '/', secret }));
    if (req.headers['x-motu-lab'] !== secret) return json(403, { error: 'reload this page: the lab was started again' });
    return answer(req, res);
  });
  const attached = createServer((req, res) => answer(req, res));

  async function answer(req, res) {
    const json = (status, body) => say(res, status, 'application/json', JSON.stringify(body));
    const { pathname } = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && pathname === '/view') return json(200, await view());
      if (req.method === 'POST' && pathname === '/act') {
        let body = '';
        for await (const d of req) if ((body += d).length > 1e6) return json(413, { error: 'too long' });
        return json(200, await act(JSON.parse(body)));
      }
      return json(404, { error: 'nothing here' });
    } catch (e) {
      // The product, not this page: it went away, or never answered.
      return json(502, { error: e.message });
    }
  }
  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    attach: (socket) => attached.emit('connection', socket),
    close: () => { lab.close(); attached.closeAllConnections(); server.closeAllConnections(); return new Promise((r) => server.close(r)); },
  };
}

/** The flows of several evidence files as one list. The page replays a flow by its name, so two may not share one. */
export function oneList(read) {
  const from = new Map();
  return read.flatMap(({ file, flows }) => flowList(flows).map((f) => {
    if (from.has(f.name)) throw new Error(`two flows are named "${f.name}": in ${basename(from.get(f.name))} and in ${basename(file)}`);
    from.set(f.name, file);
    return f;
  }));
}

/** Exit code: 0 it was stopped here, 2 it could not start. */
export async function openCommand(argv, { opener, readLabEvidence, usage }) {
  const how = opener(argv);
  if (!how) { console.log(usage); return 2; }
  const port = Number(argv.port ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port wants a port number, got "${argv.port}"`);
  const files = argv._.map((f) => resolve(f));
  const flows = oneList(await Promise.all(files.map(async (file) => ({ file, flows: await readLabEvidence(file) }))));
  const target = argv.tether === undefined ? null : tetherTarget(argv, { slug: argv.tether, root: process.cwd() });
  if (target?.error) { console.error(color.red(`✗ ${target.error}`)); return target.code; }
  const first = await how.open(); // a wrong address is said here, not on the page
  let given = first;
  const page = await serveLab({ flows, port, open: async () => { const c = given ?? (await how.open()); given = null; return c; } });
  console.log(`${color.green('✓')} ${color.bold('the lab is open')} at ${page.url}`);
  console.log(color.dim(`  this computer only${files.length ? `, with the flows of ${files.map((f) => basename(f)).join(' and ')}` : ''}; Ctrl-C closes the page, not the product`));
  const stopped = new Promise((r) => { for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, r); });
  let tether = null;
  if (target) {
    try {
      tether = await openTether({ ...target, lab: true, attach: page.attach });
    } catch (e) {
      await page.close();
      console.error(color.red(`✗ ${e.message}`));
      return e.status && e.status < 500 ? 1 : 2;
    }
    console.log(`${color.green('✓')} and for ${target.minutes} minutes at ${target.base}/${target.repo}/tethered/${target.slug}`);
    console.log(color.dim('  Whoever holds the repo\'s control link changes what runs HERE.'));
    void tether.closed.then(() => console.log(color.yellow('no longer tethered: the page is on this computer only')));
  }
  await stopped;
  tether?.close();
  await page.close();
  return 0;
}
