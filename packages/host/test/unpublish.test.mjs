// Taking a lagoon down: what goes, what a shared chunk survives, and what is refused.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLagoonHost } from '../src/server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'motu-unpublish-'));
const host = createLagoonHost({ dir, token: 'T' });
await new Promise((r) => host.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${host.server.address().port}`;
after(() => { host.server.close(); host.server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });

const post = (path, body, token = 'T') => fetch(`${base}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body });
const pub = (repo, slug, body, sha) => post(`/api/publish?repo=${repo}&slug=${slug}&title=x&sha=${sha}`, body);
const down = async (repo, slug, builds, extra = '', token) => {
  const r = await post(`/api/unpublish?repo=${repo}&slug=${slug}&builds=${builds}${extra}`, undefined, token);
  return { status: r.status, body: await r.json() };
};
const status = async (path) => (await fetch(`${base}${path}`)).status;

test('old builds go, latest stays; a dry run and a wrong token remove nothing', async () => {
  await pub('a/one', 'app', '<p>first</p>', 'aaaaaaa1');
  await pub('a/one', 'app', '<p>second</p>', 'bbbbbbb2');
  assert.equal((await down('a/one', 'app', 'old', '', 'nope')).status, 401);
  const dry = await down('a/one', 'app', 'old', '&dryRun=1');
  assert.deepEqual([dry.body.removed.map((r) => r.sha), dry.body.kept, dry.body.bytes], [['aaaaaaa1'], 1, 12]);
  assert.equal(await status('/a/one/aaaaaaa1/app'), 200);
  assert.equal((await down('a/one', 'app', 'old')).body.removed.length, 1);
  assert.equal(await status('/a/one/aaaaaaa1/app'), 404);
  assert.equal(await status('/a/one/latest/app'), 200);
});

test('one build: refused while latest serves it, or when the request does not say how much', async () => {
  assert.equal((await down('a/one', 'app', 'bbbbbbb2')).status, 409);
  assert.equal((await down('a/one', 'app', 'ccccccc3')).status, 404);
  assert.equal((await down('a/one', 'app', '')).status, 400);
  assert.equal(await status('/a/one/latest/app'), 200);
});

test('a whole lagoon goes with its aliases; bytes another lagoon holds do not', async () => {
  await pub('a/two', 'copy', '<p>second</p>', 'ddddddd4');
  const r = await down('a/two', 'copy', 'all');
  assert.deepEqual([r.body.removed.length, r.body.bytes], [1, 0]);
  assert.equal(await status('/a/two/latest/copy'), 404);
  assert.ok(!(await (await fetch(`${base}/api/repos`)).json()).repos.some((x) => x.repo === 'a/two'));
  assert.equal(await status('/a/one/latest/app/__motu_frame'), 200);
});
