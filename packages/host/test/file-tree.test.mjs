// A FILE TREE: a directory served from content-addressed parts, whole or by byte range. What a JVM in
// the browser reads its jars through, so everything here is a way a jar could come back wrong: a range
// that straddles two parts, a suffix range, a range past the end, a file whose part never arrived.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createLagoonHost } from '../src/server.mjs';
import { parseTree, parseRange } from '../src/manifest.mjs';

const dir = mkdtempSync(resolve(tmpdir(), 'motu-tree-'));
const { server } = createLagoonHost({ dir, token: 'ADMIN' });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const B = `http://127.0.0.1:${server.address().port}`;
const AUTH = { authorization: 'Bearer ADMIN' };

let pass = 0;
let fail = 0;
const t = (name, ok, detail = '') => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` -> ${detail}` : ''}`);
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const put = (b) => fetch(`${B}/api/blobs/${sha(b)}`, { method: 'PUT', headers: AUTH, body: b });

// A file of 10 bytes in parts of 4: "0123" "4567" "89".
const PART = 4;
const big = Buffer.from('0123456789');
const parts = ['0123', '4567', '89'].map((s) => Buffer.from(s)); // copies: fetch may send a view's whole buffer
const small = Buffer.from('<b>'); // one part (parts are 4 bytes here)
const tree = { motu: 'file-tree/1', part: PART, files: {
  'cp/app.jar': { size: big.length, parts: parts.map(sha) },
  'index.html': { size: small.length, parts: [sha(small)], isolate: true },
} };
const treeBytes = Buffer.from(JSON.stringify(tree));
for (const b of [...parts, small, treeBytes]) { const r = await put(b); if (r.status !== 200) console.log("put", r.status, await r.text()); }
const at = (p) => `${B}/__motu_tree/${sha(treeBytes)}/${p}`;

{
  const r = await fetch(at('cp/app.jar'));
  t('a whole file is its parts in order', r.status === 200 && (await r.text()) === '0123456789', String(r.status));
  t('…cached for good, and ranges are offered', /immutable/.test(r.headers.get('cache-control')) && r.headers.get('accept-ranges') === 'bytes');
}
{
  const r = await fetch(at('cp/app.jar'), { headers: { range: 'bytes=2-8' } });
  t('a range across three parts', r.status === 206 && (await r.text()) === '2345678' && r.headers.get('content-range') === 'bytes 2-8/10', `${r.status} ${r.headers.get('content-range')}`);
}
{
  const r = await fetch(at('cp/app.jar'), { headers: { range: 'bytes=-3' } });
  t('a suffix range is the last bytes', r.status === 206 && (await r.text()) === '789');
  const open = await fetch(at('cp/app.jar'), { headers: { range: 'bytes=7-' } });
  t('an open range runs to the end', open.status === 206 && (await open.text()) === '789');
  const past = await fetch(at('cp/app.jar'), { headers: { range: 'bytes=10-12' } });
  t('a range past the end is 416 with the size', past.status === 416 && past.headers.get('content-range') === 'bytes */10', String(past.status));
}
{
  const r = await fetch(at('index.html'));
  t('a page in a tree is served as html', r.status === 200 && /text\/html/.test(r.headers.get('content-type')) && (await r.text()) === '<b>');
  t('…a page marked isolate isolates itself', r.headers.get('document-isolation-policy') === 'isolate-and-require-corp' && r.headers.get('cross-origin-embedder-policy') === 'require-corp');
  const under = await fetch(at('index.html?motu-coi=1'));
  t('…but not under a parent that is isolated already (it would get a process of its own)', under.status === 200 && !under.headers.get('document-isolation-policy') && under.headers.get('cross-origin-embedder-policy') === 'require-corp');
  // require-corp, not credentialless: under a shell isolated by require-corp (a browser without credentialless) a
  // frame or worker that says credentialless says nothing that browser knows, and is refused.
  t('a tree\'s files say require-corp, which every browser that isolates knows', (await fetch(at('cp/app.jar'))).headers.get('cross-origin-embedder-policy') === 'require-corp');
  t('a file that is not marked does not isolate itself', !(await fetch(at('cp/app.jar'))).headers.get('document-isolation-policy'));
  const h = await fetch(at('cp/app.jar'), { method: 'HEAD', headers: { range: 'bytes=0-1' } });
  t('HEAD answers the length of the range, no body', h.status === 206 && h.headers.get('content-length') === '2');
}
{
  const none = await fetch(at('cp/other.jar'));
  t('a name the tree lacks is 404', none.status === 404);
  const notTree = await fetch(`${B}/__motu_tree/${sha(small)}/index.html`);
  t('a chunk that is not a tree serves nothing', notTree.status === 404);
  const gone = { motu: 'file-tree/1', part: PART, files: { 'x.jar': { size: 8, parts: [sha(parts[0]), sha('never sent')] } } };
  const goneBytes = Buffer.from(JSON.stringify(gone));
  await put(goneBytes);
  const r = await fetch(`${B}/__motu_tree/${sha(goneBytes)}/x.jar`);
  t('a file with a part missing is 404, never a short file', r.status === 404, String(r.status));
}
{
  t('a tree whose part count does not fit its size is refused', parseTree(JSON.stringify({ ...tree, files: { a: { size: 9, parts: [sha('x')] } } })) === null);
  t('several ranges fall back to the whole file', parseRange('bytes=0-1,4-5', 10) === null);
  const one = { size: 1, parts: [sha('x')] };
  t('a file marked with an encoding the host does not serve is refused', parseTree(JSON.stringify({ ...tree, files: { a: { ...one, encoding: 'zip' } } })) === null);
  t('an isolate mark that is not a boolean is refused', parseTree(JSON.stringify({ ...tree, files: { a: { ...one, isolate: 'yes' } } })) === null);
  t('br and isolate marks are kept', parseTree(JSON.stringify({ ...tree, files: { a: { ...one, encoding: 'br', isolate: true } } }))?.files.a.encoding === 'br');
}
{
  // A file with an address of its own: a permanent redirect there, only when that tree holds these bytes.
  const entry = { size: big.length, parts: parts.map(sha) };
  const own = Buffer.from(JSON.stringify({ motu: 'file-tree/1', part: PART, files: { 'app.jar': entry } }));
  const other = Buffer.from(JSON.stringify({ motu: 'file-tree/1', part: PART, files: { 'app.jar': { size: small.length, parts: [sha(small)] } } }));
  const wide = Buffer.from(JSON.stringify({ motu: 'file-tree/1', part: 8, files: { 'app.jar': { size: big.length, parts: [sha('01234567'), sha('89')] } } }));
  const build = { motu: 'file-tree/1', part: PART, files: {
    'cp/app.jar': { ...entry, at: sha(own) },
    'cp/wrong.jar': { ...entry, at: sha(other) },
    'cp/absent.jar': { ...entry, at: sha('no such tree') },
    'cp/cut.jar': { ...entry, at: sha(wide) },
  } };
  const buildBytes = Buffer.from(JSON.stringify(build));
  for (const b of [own, other, wide, buildBytes]) await put(b);
  const in_ = (p) => `${B}/__motu_tree/${sha(buildBytes)}/${p}`;
  const r = await fetch(in_('cp/app.jar'), { redirect: 'manual' });
  t('a file with its own address is a permanent redirect there', r.status === 308 && r.headers.get('location') === `/__motu_tree/${sha(own)}/app.jar`, `${r.status} ${r.headers.get('location')}`);
  t('…cached for good, as the tree is', /immutable/.test(r.headers.get('cache-control')));
  const followed = await fetch(in_('cp/app.jar'), { headers: { range: 'bytes=2-8' } });
  t('…and a range asked through it comes back right', followed.status === 206 && (await followed.text()) === '2345678');
  for (const [name, why] of [['cp/wrong.jar', 'holds another file'], ['cp/absent.jar', 'is not on this host'], ['cp/cut.jar', 'cuts its parts otherwise']]) {
    const x = await fetch(in_(name), { redirect: 'manual' });
    t(`a file whose own tree ${why} is served where it is`, x.status === 200 && (await x.text()) === '0123456789', String(x.status));
  }
  t('an address that is not a hash is refused', parseTree(JSON.stringify({ ...tree, files: { a: { size: 1, parts: [sha('x')], at: 'elsewhere' } } })) === null);
}

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
