// `motu lab open` — the lab of a product that is up, as a page: its states, what is real around it, the
// knobs of each stand-in beside the calls it received, and every fact, read again as it moves.
//
// A TETHERED LAGOON THAT STAYS HOME. It shows what runs on this computer and can change it, so it listens on
// the loopback only, answers to this computer's own names only (a site that points its name at 127.0.0.1 gets
// nothing), and acts only for the page it served (each start has a secret, sent with every request).
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { checkHealth, flowList, plainManifest, runLabFlows, LabRefusal, LabUnreachable } from '@motujs/lab';
import { color } from '../../lib/util.mjs';

const PAGE = resolve(dirname(fileURLToPath(import.meta.url)), 'open.html');
/** A step may wait for the product's own work (`settle`): its own deadline ends it, not this one. */
const STEP_MS = 600_000;
const ACTS = new Set(['enter', 'fire', 'advance', 'reset']);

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
 * @returns {Promise<{ url: string, close(): Promise<void> }>}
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

  async function act(step) {
    const client = await lab.get();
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

  const server = createServer(async (req, res) => {
    const say = (status, type, body) => {
      res.writeHead(status, {
        'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      res.end(body);
    };
    const json = (status, body) => say(status, 'application/json', JSON.stringify(body));
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return json(403, { error: 'this page is for the computer it runs on' });
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && pathname === '/') return say(200, 'text/html; charset=utf-8', readFileSync(PAGE, 'utf8').replace('__SECRET__', secret));
    if (req.headers['x-motu-lab'] !== secret) return json(403, { error: 'reload this page: the lab was started again' });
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
  });
  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => { lab.close(); server.closeAllConnections(); return new Promise((r) => server.close(r)); },
  };
}

/** Exit code: 0 it was stopped here, 2 it could not start. */
export async function openCommand(argv, { opener, readLabEvidence, usage }) {
  const how = opener(argv);
  if (!how) { console.log(usage); return 2; }
  const port = Number(argv.port ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port wants a port number, got "${argv.port}"`);
  const file = argv._[0] && resolve(argv._[0]);
  const flows = file ? await readLabEvidence(file) : {};
  const first = await how.open(); // a wrong address is said here, not on the page
  let given = first;
  const page = await serveLab({ flows, port, open: async () => { const c = given ?? (await how.open()); given = null; return c; } });
  console.log(`${color.green('✓')} ${color.bold('the lab is open')} at ${page.url}`);
  console.log(color.dim(`  this computer only${file ? `, with the flows of ${basename(file)}` : ''}; Ctrl-C closes the page, not the product`));
  await new Promise((r) => { for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, r); });
  await page.close();
  return 0;
}
