// `motu fixtures capture` — evidence data from the app's OWN backend, keyed as the contract calls it.
//
// WHY. Evidence data must come from the application, never be invented to make a frame render. A
// project whose backend is not TypeScript (FastAPI, Flask, Rails) usually has no captured responses
// at all: its tests run against the server, and the frontend has nothing to replay. `motu fixtures
// record` cannot fill that gap when the calls come from a region's SOURCE rather than from an island
// mounted alone — it records what a focused island asks for, and a props-in island asks for nothing.
//
// So this asks the backend directly, through the SAME route table and the SAME request building as
// `RestTransport` (both derived from the OpenAPI document by `collectOperations`), and writes what
// came back as `Fixture[]` — `{ service, method, match: [args], response }`, or `{ …, status }` for a
// call the backend refused. A fixture captured here is matched by `MockTransport` exactly as the
// generated call is made, so the lagoon replays the backend's answer, not a hand-written one.
//
//   motu fixtures capture --openapi lib/generated/openapi.json --calls motu/capture.json \
//       --out lib/fixtures/captured.ts [--base http://localhost:8000] [--token-env TOKEN] [--overlay f]
//
// `--calls` is a JSON array: `{ "service": "admin", "method": "listAuditEvents", "args": { … } }`.
// The token, when the API needs one, is read from the environment variable `--token-env` names and
// sent as `Authorization: Bearer …`; it is never written to the output.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MotuError, RestTransport } from '@motujs/runtime';
import { routesFromOpenApi } from '../lib/openapi-contract.mjs';
import { color } from '../lib/util.mjs';

function readJson(path, what) {
  const full = resolve(String(path));
  if (!existsSync(full)) throw new Error(`${what} not found: ${full}`);
  return JSON.parse(readFileSync(full, 'utf8'));
}

export async function fixturesCaptureCommand(argv) {
  if (!argv.openapi || !argv.calls || !argv.out) {
    console.error('usage: motu fixtures capture --openapi <doc> --calls <calls.json> --out <file.ts|file.json>');
    console.error('                             [--base <url>] [--token-env <VAR>] [--overlay <file>]');
    process.exit(2);
  }
  let doc;
  let calls;
  let overlay = {};
  try {
    doc = readJson(argv.openapi, 'OpenAPI document');
    calls = readJson(argv.calls, 'calls file');
    if (argv.overlay) overlay = readJson(argv.overlay, 'overlay');
  } catch (err) {
    console.error(color.red(`✗ ${String(err.message).split('\n')[0]}`));
    process.exit(2);
  }
  if (!Array.isArray(calls) || calls.length === 0) {
    console.error(color.red('✗ --calls must be a non-empty JSON array of { service, method, args }'));
    process.exit(2);
  }

  const base = String(argv.base ?? 'http://localhost:8000');
  let token;
  if (argv['token-env']) {
    token = process.env[String(argv['token-env'])];
    if (!token) {
      console.error(color.red(`✗ $${argv['token-env']} is empty — set it to the API token to capture with`));
      process.exit(2);
    }
  }
  const transport = new RestTransport(routesFromOpenApi(doc, overlay), {
    base,
    headers: () => (token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const fixtures = [];
  let unreachable = 0;
  for (const c of calls) {
    const args = c.args ?? {};
    const label = `${c.service}.${c.method}(${JSON.stringify(args)})`;
    try {
      const response = await transport.call(c.service, c.method, [args]);
      fixtures.push({ service: c.service, method: c.method, match: [args], response });
      console.log(`  ${color.green('✓')} ${label}`);
    } catch (err) {
      if (err instanceof MotuError && /^motu: /.test(err.message)) {
        // The CALL is wrong (no such route, a missing path parameter): the calls file contradicts the
        // document. Nothing the backend said.
        console.error(`  ${color.red('✗')} ${label} → ${err.message}`);
        process.exit(1);
      }
      if (err instanceof MotuError) {
        // A refusal is the backend's answer too: kept, so the lagoon can show it.
        fixtures.push({ service: c.service, method: c.method, match: [args], status: err.status, message: err.message });
        console.log(`  ${color.yellow('!')} ${label} → ${err.status}`);
      } else {
        unreachable += 1;
        console.error(`  ${color.red('✗')} ${label} → ${String(err?.message ?? err).split('\n')[0]}`);
      }
    }
  }
  if (unreachable) {
    // Nothing answered: an environment problem, not a contradiction. Write nothing.
    console.error(color.red(`✗ ${unreachable} call(s) could not reach ${base} — is the backend running? Nothing written.`));
    process.exit(2);
  }

  const out = resolve(String(argv.out));
  mkdirSync(dirname(out), { recursive: true });
  // The token travels by environment, never by argument, so the command line is safe to write down.
  const refresh = `motu ${process.argv.slice(2).join(' ')}`;
  const json = JSON.stringify(fixtures, null, 2);
  const text = out.endsWith('.json')
    ? `${json}\n`
    : `// CAPTURED by \`motu fixtures capture\` from ${base} — the backend's own answers, not hand-written.\n` +
      `// Refresh: ${refresh}\n` +
      `// Plain data with no imports, so every evidence loader can read it; type it at the point of use.\n` +
      `export const captured = ${json};\n`;
  writeFileSync(out, text);
  console.log(`motu fixtures capture: wrote ${fixtures.length} fixture(s) to ${out}`);
}
