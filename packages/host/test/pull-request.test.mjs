// A pull request's builds: at an address of their own, `latest` untouched, and gone together.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLagoonHost } from '../src/server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'motu-pr-'));
const host = createLagoonHost({ dir, token: 'T' });
await new Promise((r) => host.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${host.server.address().port}`;
after(() => { host.server.close(); host.server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });

const post = async (path, body, token = 'T') => {
  const r = await fetch(`${base}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body });
  return { status: r.status, body: await r.json() };
};
const pub = (slug, body, q = '') => post(`/api/publish?repo=a/one&slug=${slug}&title=x${q}`, body);
const frame = async (ref, slug = 'app') => {
  const r = await fetch(`${base}/a/one/${ref}/${slug}/__motu_frame`);
  return r.status === 200 ? (await r.text()).match(/<p>(.*?)<\/p>/)?.[1] : r.status;
};

test('a pull request moves its own address only', async () => {
  await pub('app', '<p>main</p>', '&sha=aaaaaaa1&branch=main');
  const r = await pub('app', '<p>pr first</p>', '&sha=bbbbbbb2&branch=main&pr=12');
  assert.deepEqual(r.body.urls, { pr: '/a/one/pr-12/app', immutable: '/a/one/bbbbbbb2/app' });
  await pub('app', '<p>pr second</p>', '&sha=ccccccc3&pr=12');
  assert.deepEqual([await frame('latest'), await frame('main'), await frame('pr-12'), await frame('bbbbbbb2')], ['main', 'main', 'pr second', 'pr first']);
  assert.equal((await fetch(`${base}/a/one/pr-12/app`)).status, 200);
});

test('a lagoon only a pull request published is served, and not listed', async () => {
  await pub('fresh', '<p>new</p>', '&pr=12');
  assert.equal(await frame('pr-12', 'fresh'), 'new');
  assert.equal(await frame('latest', 'fresh'), 404);
  const { repos } = await (await fetch(`${base}/api/repos`)).json();
  assert.deepEqual(repos.find((r) => r.repo === 'a/one').slugs, ['app']);
});

test('what is not a pull request number publishes nothing', async () => {
  for (const bad of ['0', 'x', '1.5', '']) assert.equal((await pub('app', '<p>bad</p>', `&pr=${bad}`)).status, 400);
  assert.equal(await frame('latest'), 'main');
});

test('it is taken down whole, and nothing else is', async () => {
  await pub('app', '<p>other</p>', '&sha=ddddddd4&pr=13');
  assert.equal((await post('/api/unpublish?repo=a/one&pr=12', undefined, 'no')).status, 401);
  assert.equal((await post('/api/unpublish?repo=a/one&pr=12&builds=all')).status, 400);
  assert.equal((await post('/api/unpublish?repo=a/one&pr=')).status, 400);
  assert.equal((await post('/api/unpublish?repo=a/one&pr=12&dryRun=1')).body.removed.length, 3);
  assert.equal(await frame('pr-12'), 'pr second');
  assert.equal((await post('/api/unpublish?repo=a/one&pr=12&slug=fresh')).body.removed.length, 1);
  assert.equal((await post('/api/unpublish?repo=a/one&pr=12')).body.removed.length, 2);
  assert.deepEqual([await frame('pr-12'), await frame('bbbbbbb2'), await frame('latest'), await frame('pr-13')], [404, 404, 'main', 'other']);
  const again = await post('/api/unpublish?repo=a/one&pr=12');
  assert.deepEqual([again.status, again.body.removed.length], [200, 0]);
});
