// A native renderer's staged web build, published as file trees and read back the way the JVM in the
// viewer's browser reads it: the page's classpath.json names every other tree, a jar comes back whole
// or by any byte range (across the parts a large file is cut into), and a republish sends nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createLagoonHost } from '../../host/src/server.mjs';
import { bakeNativeWeb, nativeWebTrees, nativeWebLibraries, publishedNativeWeb, sendNativeWeb, PART } from '../src/lib/native-web.mjs';

const put = (root, rel, body) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), body);
};

test('a staged web build is published as trees the bridge page can read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-native-web-'));
  // Bigger than one part, with a recognisable byte at every offset.
  const framework = Buffer.alloc(PART + 5);
  for (let i = 0; i < framework.length; i++) framework[i] = (i * 7) & 0xff;
  put(dir, 'index.html', '<!doctype html><p>bridge</p>');
  put(dir, 'jvm/cheerpj-preload.json', '{}');
  put(dir, 'res/AndroidManifest.xml', '<manifest/>');
  put(dir, 'cp/001-app.jar', 'APPJAR');
  put(dir, 'android-all/framework.jar', framework);
  put(dir, 'native/motu_native.mjs', 'export default 1;');
  put(dir, 'native/fonts/Roboto-Regular.ttf', 'FONT');
  put(dir, 'boot/boot-classes.bin', 'MBC1');
  put(dir, 'classpath.json', JSON.stringify({
    classpath: ['/app/h/1111/cp/001-app.jar'],
    androidAll: '/app/android-all/framework.jar',
    native: true,
    dirs: { '/native': '/h/2222/native' },
    bootClasses: '/app/h/3333/boot/boot-classes.bin',
  }));

  const { server } = createLagoonHost({ dir: mkdtempSync(join(tmpdir(), 'motu-native-host-')), token: 'T' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const trees = nativeWebTrees(dir);
    assert.match(trees.rendererUrl, /^\/__motu_tree\/[0-9a-f]{64}\/index\.html\?native&bridge$/);
    const first = await sendNativeWeb({ base, token: 'T', blobs: trees.blobs });
    assert.equal(first.sent, trees.blobs.size);

    const pageDir = trees.rendererUrl.replace(/index\.html.*$/, '');
    const cp = await (await fetch(`${base}${pageDir}classpath.json`)).json();
    // What the JVM reads is under CheerpJ's /app/, which is the server root.
    const jar = cp.classpath[0].replace(/^\/app/, '');
    assert.match(jar, /^\/__motu_tree\/[0-9a-f]{64}\/001-app\.jar$/);
    assert.equal(await (await fetch(`${base}${jar}`)).text(), 'APPJAR');
    assert.equal(await (await fetch(`${base}${cp.bootClasses.replace(/^\/app/, '')}`)).text(), 'MBC1');
    assert.equal(await (await fetch(`${base}${cp.dirs['/native']}/fonts/Roboto-Regular.ttf`)).text(), 'FONT');
    assert.equal(await (await fetch(`${base}${pageDir}res/AndroidManifest.xml`)).text(), '<manifest/>');
    assert.equal(await (await fetch(`${base}${pageDir}jvm/cheerpj-preload.json`)).text(), '{}');
    assert.equal(await (await fetch(`${base}${pageDir}index.html`)).text(), '<!doctype html><p>bridge</p>');

    // The framework jar, by a range that straddles its two parts.
    const fw = cp.androidAll.replace(/^\/app/, '');
    const r = await fetch(`${base}${fw}`, { headers: { range: `bytes=${PART - 3}-${PART + 2}` } });
    assert.equal(r.status, 206);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), framework.subarray(PART - 3, PART + 3));
    assert.equal(r.headers.get('content-range'), `bytes ${PART - 3}-${PART + 2}/${framework.length}`);

    // Nothing changed, nothing sent: every URL above stays the same.
    const again = await sendNativeWeb({ base, token: 'T', blobs: nativeWebTrees(dir).blobs });
    assert.equal(again.sent, 0);
    assert.equal(nativeWebTrees(dir).rendererUrl, trees.rendererUrl);
  } finally {
    server.close();
  }
});

test('a directory that is not a staged build is refused by name', () => {
  assert.throws(() => nativeWebTrees(mkdtempSync(join(tmpdir(), 'motu-not-web-'))), /not a staged native web build/);
});

test("a build's native libraries are read back, and baked where the phone says them", () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-native-web-'));
  assert.equal(nativeWebLibraries(dir), null, 'nothing staged');
  put(dir, 'classpath.json', JSON.stringify({ classpath: [] }));
  assert.equal(nativeWebLibraries(dir), null, 'a build older than the list');
  put(dir, 'classpath.json', JSON.stringify({ classpath: [], nativeLibraries: { translated: [], notRun: [] } }));
  assert.equal(nativeWebLibraries(dir), null, 'an app with none');
  put(dir, 'motu-web.json', JSON.stringify({ nativeLibraries: { translated: ['libgame.so'], notRun: [] } }));
  const libraries = nativeWebLibraries(dir);
  assert.deepEqual(libraries, { translated: ['libgame.so'], notRun: [] });
  const run = (html) => { const g = {}; new Function('window', html.match(/<script>([\s\S]*?)<\/script>/)[1])(g); return g; };
  const html = bakeNativeWeb('<!doctype html><p>lagoon</p>', '/r?a', libraries);
  assert.deepEqual(run(html), { __MOTU_NATIVE_URL__: '/r?a', __MOTU_NATIVE_LIBRARIES__: libraries });
  assert.ok(html.endsWith('<!doctype html><p>lagoon</p>'));
  assert.deepEqual(run(bakeNativeWeb('<p/>', '/r', null)), { __MOTU_NATIVE_URL__: '/r' });
  // A name cannot close the script it is baked into, and is still read as itself.
  const hostile = { translated: ['x</script><script>alert(1)</script>'], notRun: [] };
  assert.equal(bakeNativeWeb('<p/>', '/r', hostile).match(/<\/script>/g).length, 1);
  assert.deepEqual(run(bakeNativeWeb('<p/>', '/r', hostile)).__MOTU_NATIVE_LIBRARIES__, hostile);
});

test('a build staged as one directory (motu-web.json) is one tree: compressed files go encoded, the page isolates itself', async () => {
  const { brotliCompressSync } = await import('node:zlib');
  const { createHash } = await import('node:crypto');
  const dir = mkdtempSync(join(tmpdir(), 'motu-native-whole-'));
  const snapshot = Buffer.from('SNAP'.repeat(50000));
  put(dir, 'snap/web/index.html', '<!doctype html><p>wjasm</p>');
  put(dir, 'snap/app.snap', snapshot);
  put(dir, 'snap/app.snap.br', brotliCompressSync(snapshot));
  put(dir, 'site/java.wasm', 'WASM');
  put(dir, 'host.json', '{"mounts":[]}');
  put(dir, 'motu-web.json', JSON.stringify({
    motu: 'native-web-tree/1',
    renderer: 'snap/web/index.html?mode=restore&site=../../site&snap=../app.snap&bridge',
    encoded: ['snap/app.snap'],
    isolate: ['snap/web/index.html'],
  }));

  const { server } = createLagoonHost({ dir: mkdtempSync(join(tmpdir(), 'motu-native-host-')), token: 'T' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const trees = nativeWebTrees(dir);
    assert.match(trees.rendererUrl, /^\/__motu_tree\/[0-9a-f]{64}\/snap\/web\/index\.html\?mode=restore&site=\.\.\/\.\.\/site&snap=\.\.\/app\.snap&bridge$/);
    // The raw snapshot is not sent: only its brotli copy, stored as the file.
    assert.ok(!trees.blobs.has(createHash('sha256').update(snapshot).digest('hex')));
    await sendNativeWeb({ base, token: 'T', blobs: trees.blobs });

    const page = new URL(trees.rendererUrl, base);
    const res = await fetch(page);
    assert.equal(await res.text(), '<!doctype html><p>wjasm</p>');
    assert.equal(res.headers.get('document-isolation-policy'), 'isolate-and-require-corp');

    // Resolved from the page, as the page resolves it; fetch decodes the encoding as a browser does.
    const snap = await fetch(new URL('../app.snap', page), { headers: { range: 'bytes=0-3' } });
    assert.equal(snap.status, 200, 'an encoded file is sent whole, a range is not honoured');
    assert.equal(snap.headers.get('content-encoding'), 'br');
    assert.equal(snap.headers.get('accept-ranges'), null);
    assert.ok(Buffer.from(await snap.arrayBuffer()).equals(snapshot));

    const wasm = await fetch(new URL('../../site/java.wasm', page));
    assert.equal(wasm.headers.get('content-type'), 'application/wasm');
    assert.equal(wasm.headers.get('document-isolation-policy'), null);
    assert.equal(await wasm.text(), 'WASM');
    assert.equal((await fetch(new URL('../../motu-web.json', page))).status, 404, 'the description is not published');
  } finally {
    server.close();
  }
});

test('motu-web.json that names a file outside the build, or an encoded file without its .br, is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-native-whole-'));
  put(dir, 'index.html', 'x');
  put(dir, 'big.bin', 'raw');
  put(dir, 'motu-web.json', JSON.stringify({ motu: 'native-web-tree/1', renderer: '../index.html' }));
  assert.throws(() => nativeWebTrees(dir), /inside the build/);
  put(dir, 'motu-web.json', JSON.stringify({ motu: 'native-web-tree/1', renderer: 'index.html', encoded: ['big.bin'] }));
  assert.throws(() => nativeWebTrees(dir), /no big\.bin\.br/);
});

test('a file the host would not serve is refused, instead of a tree that is never found', () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-native-name-'));
  put(dir, 'motu-web.json', JSON.stringify({ motu: 'native-web-tree/1', renderer: 'index.html?bridge' }));
  put(dir, 'index.html', '<!doctype html>');
  assert.match(nativeWebTrees(dir).rendererUrl, /index\.html\?bridge$/);
  put(dir, 'host/Outer$Inner.class', 'CAFE');
  assert.throws(() => nativeWebTrees(dir), /Outer\$Inner\.class: a lagoon host serves no file of this name/);
});

test('a large file of a one-directory build has an address of its own: two builds share it, scripts and pages stay', async () => {
  const { SHARED_AT } = await import('../src/lib/native-web.mjs');
  const jvm = Buffer.alloc(SHARED_AT + 5, 7);
  const script = Buffer.alloc(SHARED_AT + 5, 1);
  const build = (app) => {
    const dir = mkdtempSync(join(tmpdir(), 'motu-native-share-'));
    put(dir, 'snap/web/index.html', `<!doctype html><p>${app}</p>`);
    put(dir, 'site/java.wasm', jvm);
    put(dir, 'site/java.js', script);
    put(dir, 'site/small.bin', 'tiny');
    put(dir, 'motu-web.json', JSON.stringify({ motu: 'native-web-tree/1', renderer: 'snap/web/index.html?bridge', isolate: ['snap/web/index.html'] }));
    return nativeWebTrees(dir);
  };
  const one = build('one'), two = build('two');
  const { server } = createLagoonHost({ dir: mkdtempSync(join(tmpdir(), 'motu-native-host-')), token: 'T' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await sendNativeWeb({ base, token: 'T', blobs: one.blobs });
    await sendNativeWeb({ base, token: 'T', blobs: two.blobs });
    const at = (t, rel) => fetch(new URL(rel, new URL(t.rendererUrl, base)), { redirect: 'manual' });
    const [a, b] = [await at(one, '../../site/java.wasm'), await at(two, '../../site/java.wasm')];
    assert.notEqual(one.rendererUrl, two.rendererUrl, 'two builds');
    assert.equal(a.status, 308);
    assert.equal(a.headers.get('location'), b.headers.get('location'), 'one address for the same JVM');
    assert.match(a.headers.get('location'), /^\/__motu_tree\/[0-9a-f]{64}\/java\.wasm$/);
    const wasm = await fetch(new URL(a.headers.get('location'), base));
    assert.equal(wasm.headers.get('content-type'), 'application/wasm');
    assert.ok(Buffer.from(await wasm.arrayBuffer()).equals(jvm));
    assert.equal((await at(one, '../../site/java.js')).status, 200, 'a script stays beside what it loads');
    assert.equal((await at(one, '../../site/small.bin')).status, 200, 'a small file is not worth a request more');
    assert.equal((await at(one, '')).status, 200, 'the page stays');
  } finally {
    server.close();
  }
});

test('a republish can keep the build a lagoon already runs, and names all of it', async () => {
  const { SHARED_AT } = await import('../src/lib/native-web.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'motu-native-keep-'));
  put(dir, 'snap/web/index.html', '<!doctype html><p>app</p>');
  put(dir, 'snap/web/motu/motu.js', 'old');
  put(dir, 'site/java.wasm', Buffer.alloc(SHARED_AT + 5, 7));
  put(dir, 'motu-web.json', JSON.stringify({ motu: 'native-web-tree/1', renderer: 'snap/web/index.html?a=1&plugin=motu/motu.js&bridge' }));
  const build = nativeWebTrees(dir);
  const { server } = createLagoonHost({ dir: mkdtempSync(join(tmpdir(), 'motu-native-host-')), token: 'T' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const publish = async (slug, html, files) => {
    const res = await fetch(`${base}/api/publish?repo=o/r&slug=${slug}`, {
      method: 'POST', headers: { authorization: 'Bearer T', 'content-type': 'application/vnd.motu.lagoon+json' },
      body: JSON.stringify({ motu: 'lagoon-manifest/1', html, files }),
    });
    assert.equal(res.status, 200, await res.clone().text());
  };
  try {
    await sendNativeWeb({ base, token: 'T', blobs: build.blobs });
    const page = `<script>window.__MOTU_NATIVE_URL__=${JSON.stringify(build.rendererUrl)}</script><script src="__MOTU_ASSETS__/main.js"></script>`;
    await publish('app', page, Object.fromEntries([...build.blobs.keys()].map((h) => [`__native/${h}`, h])));
    const kept = await publishedNativeWeb(`${base}/o/r/latest/app`);
    assert.equal(kept.rendererUrl, build.rendererUrl);
    assert.deepEqual(kept.hashes.sort(), [...build.blobs.keys()].sort());
    // The same engine with other page scripts: one file and the tree that names it are new, the rest is kept.
    const scripts = mkdtempSync(join(tmpdir(), 'motu-native-page-'));
    await assert.rejects(publishedNativeWeb(`${base}/o/r/latest/app`, scripts), /no page plugin for this build/);
    put(scripts, 'motu.js', 'new');
    const redone = await publishedNativeWeb(`${base}/o/r/latest/app`, scripts);
    assert.equal(redone.blobs.size, 2);
    await sendNativeWeb({ base, token: 'T', blobs: redone.blobs });
    const read = async (rel) => (await fetch(new URL(rel, new URL(redone.rendererUrl, base)))).text();
    assert.equal(await read('motu/motu.js'), 'new');
    assert.equal(await read(''), '<!doctype html><p>app</p>');
    assert.match(redone.rendererUrl, /\?a=1&plugin=motu\/motu\.js&bridge$/);
    await publish('plain', '<script src="__MOTU_ASSETS__/main.js"></script>', {});
    await assert.rejects(publishedNativeWeb(`${base}/o/r/latest/plain`), /runs no in-browser build/);
  } finally {
    server.close();
  }
});
