// `publish --remote --pr <n>` and `unpublish --pr <n>`: what the CLI sends, and the host it refuses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createLagoonHost } from '../../host/src/server.mjs';
import { assertHostTakesPr, prNumber, uploadLagoon } from '../src/lib/remote.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const dir = mkdtempSync(join(tmpdir(), 'motu-cli-pr-'));
const host = createLagoonHost({ dir, token: 'T' });
await new Promise((r) => host.server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${host.server.address().port}`;
// A host from before --pr: it answers, and says nothing of pull requests.
let posted = 0;
const old = createServer((req, res) => {
  if (req.method !== 'GET') posted++;
  res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
});
await new Promise((r) => old.listen(0, '127.0.0.1', r));
const oldUrl = `http://127.0.0.1:${old.address().port}`;
after(() => {
  for (const s of [host.server, old]) { s.close(); s.closeAllConnections(); }
  rmSync(dir, { recursive: true, force: true });
});

const motu = (...args) => new Promise((done) => {
  const p = spawn(process.execPath, [join(root, 'packages/cli/src/cli.mjs'), 'lagoon', ...args], { cwd: root, env: { ...process.env, MOTU_HOST_TOKEN: 'T' } });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  p.on('close', (code) => done({ code, out }));
});
const status = async (path) => (await fetch(`${url}${path}`)).status;

test('--pr is a number or nothing', () => {
  assert.equal(prNumber({}), null);
  assert.equal(prNumber({ pr: '12' }), 12);
  for (const pr of [true, '', '0', 'x', '1.5']) assert.throws(() => prNumber({ pr }), /pull request number/);
});

test('a host from before --pr is refused before anything is sent to it', async () => {
  await assertHostTakesPr(url);
  await assert.rejects(assertHostTakesPr(oldUrl), /before --pr/);
  const r = await motu('publish', '--remote', oldUrl, '--pr', '12');
  assert.equal(r.code, 1);
  assert.match(r.out, /before --pr/);
  assert.equal(posted, 0);
});

test('unpublish --pr shows, then removes, that pull request only', async () => {
  const send = (slug, body, pr) => uploadLagoon({ url, token: 'T', repo: 'a/one', slug, title: 'x', body, pr });
  await send('app', '<p>main</p>');
  assert.equal((await send('app', '<p>pr</p>', 12)).urls.pr, '/a/one/pr-12/app');
  const shown = await motu('unpublish', '--pr', '12', '--repo', 'a/one', '--remote', url);
  assert.equal(shown.code, 0, shown.out);
  assert.match(shown.out, /would remove.*pull request 12/);
  assert.equal(await status('/a/one/pr-12/app'), 200);
  assert.equal((await motu('unpublish', '--pr', '12', '--repo', 'a/one', '--remote', url, '--yes')).code, 0);
  assert.deepEqual([await status('/a/one/pr-12/app'), await status('/a/one/latest/app')], [404, 200]);
  assert.equal((await motu('unpublish', '--pr', '12', '--old', '--repo', 'a/one', '--remote', url)).code, 1);
});
