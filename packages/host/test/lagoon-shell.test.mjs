// THE SHELL EVERY LAGOON GETS, and the groups it replaced.
//
// `/<repo>/<ref>/<slug>` used to serve the artifact's bytes, so the URL a person bookmarks had no
// rail, no dock and no lens — and a GROUP (`/g/<name>`, a curated member list plus an immutable
// manifest) was the only way to get one. `b1719dd` had already decided that was backwards and built
// the half that mattered (`frameHref`), but never gave the canonical URL the shell, so groups
// outlived their own removal.
//
// Now the page is the shell and `/__motu_frame` is the bytes. These assertions are the two halves of
// that, plus the four addresses that must stay gone.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLagoonHost } from '../src/server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'motu-shell-'));
const host = createLagoonHost({ dir, token: 'T' });
await new Promise((r) => host.server.listen(0, '127.0.0.1', r));
const port = host.server.address().port;
const base = `http://127.0.0.1:${port}`;
const pub = (repo, slug, title, body) =>
  fetch(`${base}/api/publish?repo=${repo}&slug=${slug}&title=${title}`, {
    method: 'POST', headers: { authorization: 'Bearer T' }, body,
  });

await pub('acme/one', 'all', 'One', '<h1>ONE PAGE</h1>');
await pub('acme/two', 'all', 'Two', '<h1>TWO PAGE</h1>');
for (const slug of ['zebra', 'all', 'camera']) await pub('acme/apps', slug, slug, `<h1>${slug}</h1>`);

let pass = 0, fail = 0;
const t = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${n}${d ? ' -> ' + d : ''}`); };

const shell = await (await fetch(`${base}/acme/one/latest/all`)).text();
t('the canonical URL serves a shell, not the artifact', shell.includes('id="stage"') && !shell.includes('ONE PAGE'));
t('the shell carries the dock', shell.includes('id="tide"') || shell.includes('motu-dock') || shell.includes('Seams'), shell.length + ' bytes');
t('the rail lists BOTH lagoons', shell.includes('acme/one') && shell.includes('acme/two'));
t('the opened lagoon is the focused frame', shell.includes('/acme/one/latest/all/__motu_frame'));
t('the other lagoon points at its own address', shell.includes('/acme/two/latest/all/__motu_frame'));

// A repo that publishes several apps has all of them in everyone's rail, its own gallery first.
const railOf = (page, repo) => [...page.matchAll(/data-repo="([^"]+)" data-slug="([^"]+)"/g)].filter((m) => m[1] === repo).map((m) => m[2]).join();
t('the rail lists every lagoon of a repo', railOf(shell, 'acme/apps') === 'all,camera,zebra', railOf(shell, 'acme/apps'));
t('...the opened one first, and once', railOf(await (await fetch(`${base}/acme/apps/latest/zebra`)).text(), 'acme/apps') === 'zebra,all,camera');

const frame = await fetch(`${base}/acme/one/latest/all/__motu_frame`);
const frameText = await frame.text();
t('the frame serves the artifact', frame.status === 200 && frameText.includes('ONE PAGE'));
t('...stamped with its repo', frameText.includes('content="acme/one"'));

const idx = await (await fetch(`${base}/`)).text();
t('the root index has no Composed panel', !idx.includes('Composed'));
t('...and still lists the repositories', idx.includes('acme/one') && idx.includes('acme/two'));

t('a group URL is gone', (await fetch(`${base}/g/all`)).status === 404);
t('a manifest URL is gone', (await fetch(`${base}/m/abc/`)).status === 404);
t('the group API is gone', (await fetch(`${base}/api/group?name=x`, { method: 'POST', headers: { authorization: 'Bearer T' }, body: '[]' })).status === 404);
t('the groups API is gone', (await fetch(`${base}/api/groups`)).status === 404);

// A browser without COEP credentialless (Safari, Firefox for Android) is not isolated by the default: the shell asks
// for require-corp with a cookie, and the shell and its frames answer by it.
{
  const coep = (r) => r.headers.get('cross-origin-embedder-policy');
  const plain = await fetch(`${base}/acme/one/latest/all/__motu_frame`);
  const asked = await fetch(`${base}/acme/one/latest/all/__motu_frame`, { headers: { cookie: 'motu-coep=require-corp' } });
  t('a frame says credentialless by default', coep(plain) === 'credentialless' && /cookie/i.test(plain.headers.get('vary') ?? ''));
  t('...and require-corp to a browser that asked for it', coep(asked) === 'require-corp', coep(asked));
}
{
  await pub('acme/native', 'app', 'Native', '<script>window.__MOTU_NATIVE_URL__="x"</script><h1>APP</h1>');
  const plain = await fetch(`${base}/acme/native/latest/app`);
  const page = await plain.text();
  const asked = await fetch(`${base}/acme/native/latest/app`, { headers: { cookie: 'a=b; motu-coep=require-corp' } });
  t('a shell that runs its app in the browser is isolated, credentialless by default',
    plain.headers.get('cross-origin-opener-policy') === 'same-origin' && plain.headers.get('cross-origin-embedder-policy') === 'credentialless', JSON.stringify(Object.fromEntries(plain.headers)));
  t('...asks for require-corp when the browser did not isolate it', page.includes('motu-coep=require-corp') && page.includes('crossOriginIsolated'));
  t('...and is isolated by require-corp once asked', asked.headers.get('cross-origin-embedder-policy') === 'require-corp');
  t('a shell that runs nothing in the browser asks nothing', !shell.includes('motu-coep'));
}

const imm = await (await fetch(`${base}/acme/one/latest/all`)).text();
t('the shell says which axis it is on', imm.includes('today') || imm.includes('this build, forever'));

host.server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
