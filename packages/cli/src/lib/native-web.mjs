// A NATIVE renderer's WEB BUILD, published beside a lagoon: the lagoon's native islands then run their
// app in the viewer's browser (a JVM on WebAssembly) instead of asking a renderer process somebody keeps
// running. The build is a staged directory (`@motujs/android-browser`'s `stage.mjs`, experimental):
//
//   index.html  classpath.json  jvm/…  res/…                     the page, and what it reads beside it
//   h/<hash>/<path>                                              content-addressed links to the rest
//   android-all/<jar>                                            the Android framework (215 MB)
//
// On the host it becomes FILE TREES (packages/host/src/manifest.mjs), served whole or by byte range at
// /__motu_tree/<tree hash>/<path>. One tree per content-addressed piece — each jar, the boot archive,
// each native runtime directory — so a republish that changed one jar keeps every other URL, and the
// viewer's cache with it; and one tree for the page itself, whose classpath.json names the others.
// Each file is stored as parts of PART bytes: the framework jar is far over what one upload may be.
//
// A build may instead be ONE DIRECTORY served as it is (WjASM's tools/stage-web.js): a `motu-web.json`
// beside its files names the renderer page by its relative path, the files it serves compressed from
// their `.br` copies, and the page that needs its own isolation:
//
//   { "motu": "native-web-tree/1", "renderer": "snap/web/index.html?…&bridge",
//     "encoded": ["snap/app.snap", …], "isolate": ["snap/web/index.html"] }
//
// It becomes one tree, its relative paths kept, so the page finds what it reads beside itself. Each large
// file that is not a script or a page (the JVM, the JDK, jars, a snapshot) is ALSO a tree of its own,
// named in the big tree as the file's `at`: that tree's address is the file's content, so the host
// redirects to it, and every lagoon and every build that holds the same bytes shares one copy in the
// viewer's cache. A script or a page is never moved: it resolves what it loads beside itself.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, relative } from 'node:path';

export const TREE_FORMAT = 'file-tree/1';
export const PART = 16 * 1024 * 1024;

const sha256 = (b) => createHash('sha256').update(b).digest('hex');

/** A file's parts, hashed without holding the file: [{ hash, file, start, end }]. */
function partsOf(file) {
  const size = statSync(file).size;
  const parts = [];
  const fd = openSync(file, 'r');
  try {
    for (let start = 0; start < size || parts.length === 0; start += PART) {
      const end = Math.min(size, start + PART);
      const buf = Buffer.alloc(end - start);
      readSync(fd, buf, 0, buf.length, start);
      parts.push({ hash: sha256(buf), file, start, end });
      if (end >= size) break;
    }
  } finally {
    closeSync(fd);
  }
  return { size, parts };
}

const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => statSync(join(dir, f)).isFile())
    .sort();

/**
 * The app's native libraries, as a staged build tells them: { translated, notRun } names (packages/android-browser/
 * native-libraries.js), or null when it has none to speak of.
 */
export function nativeWebLibraries(dir) {
  const spec = ['motu-web.json', 'classpath.json'].map((f) => join(dir, f)).find(existsSync);
  const told = spec ? JSON.parse(readFileSync(spec, 'utf8')).nativeLibraries : null;
  const names = (l) => (Array.isArray(l) ? l.filter((n) => typeof n === 'string') : []);
  const libraries = { translated: names(told?.translated), notRun: names(told?.notRun) };
  return libraries.translated.length + libraries.notRun.length ? libraries : null;
}

/**
 * A published page with its in-browser renderer: its address, and the app's native libraries when it has some, baked before the
 * page's own scripts for the phone to say. `<` is escaped so no name can close the script element it sits in.
 */
export function bakeNativeWeb(html, rendererUrl, libraries) {
  const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
  return `<script>window.__MOTU_NATIVE_URL__=${js(rendererUrl)}${libraries ? `;window.__MOTU_NATIVE_LIBRARIES__=${js(libraries)}` : ''}</script>\n${html}`;
}

/**
 * The trees of a staged web build. Returns the page's URL on a host, every blob to send (parts and the
 * trees themselves), and how many bytes the build holds.
 */
export const WHOLE_FORMAT = 'native-web-tree/1';

/** Files at least this large, and not a script or a page, get an address of their own (see above). */
export const SHARED_AT = 1024 * 1024;
const shareable = (name, entry) => entry.size >= SHARED_AT && !entry.isolate && !/\.(m?js|html?)$/i.test(name);

/** A build staged as one directory (`motu-web.json`): one tree, served under its own paths. */
function wholeTree(dir, spec) {
  if (spec.motu !== WHOLE_FORMAT) throw new Error(`${join(dir, 'motu-web.json')}: not ${WHOLE_FORMAT}`);
  const page = String(spec.renderer ?? '').split('?')[0];
  const inside = (name) => typeof name === 'string' && name !== '' && !name.startsWith('/') && !name.split('/').includes('..');
  if (!inside(page)) throw new Error(`${join(dir, 'motu-web.json')}: renderer must be a path inside the build`);
  const encoded = new Set(spec.encoded ?? []);
  const isolate = new Set(spec.isolate ?? []);
  for (const name of [...encoded, ...isolate]) {
    if (!inside(name) || !existsSync(join(dir, name))) throw new Error(`${join(dir, 'motu-web.json')}: ${name} is not a file of the build`);
    if (encoded.has(name) && !existsSync(join(dir, `${name}.br`))) throw new Error(`${join(dir, name)}: marked encoded, no ${name}.br beside it`);
  }
  const blobs = new Map();
  let bytes = 0;
  const files = {};
  for (const name of filesUnder(dir)) {
    if (name === 'motu-web.json' || (name.endsWith('.br') && encoded.has(name.slice(0, -3)))) continue;
    // An encoded file travels and is stored compressed: its .br copy IS the file, marked as such.
    const { size, parts } = partsOf(realpathSync(join(dir, encoded.has(name) ? `${name}.br` : name)));
    for (const p of parts) blobs.set(p.hash, p);
    // The host refuses a whole tree for one name it does not serve (host manifest.mjs, NAME), and only says so as a 404.
    if (!/^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]*$/.test(name) || name.includes('..')) throw new Error(`${join(dir, name)}: a lagoon host serves no file of this name (letters, digits and . _ @ + - only)`);
    const entry = { size, parts: parts.map((p) => p.hash), ...(encoded.has(name) ? { encoding: 'br' } : {}), ...(isolate.has(name) ? { isolate: true } : {}) };
    if (shareable(name, entry)) {
      const own = Buffer.from(JSON.stringify({ motu: TREE_FORMAT, part: PART, files: { [name.split('/').pop()]: entry } }));
      const at = sha256(own);
      blobs.set(at, { bytes: own });
      files[name] = { ...entry, at };
    } else files[name] = entry;
    bytes += size;
  }
  if (!files[page]) throw new Error(`${join(dir, page)}: the renderer page is not in the build`);
  const json = Buffer.from(JSON.stringify({ motu: TREE_FORMAT, part: PART, files }));
  const h = sha256(json);
  blobs.set(h, { bytes: json });
  return { rendererUrl: `/__motu_tree/${h}/${spec.renderer}`, blobs, bytes };
}

export function nativeWebTrees(dir) {
  if (existsSync(join(dir, 'motu-web.json'))) return wholeTree(dir, JSON.parse(readFileSync(join(dir, 'motu-web.json'), 'utf8')));
  if (!existsSync(join(dir, 'classpath.json')) || !existsSync(join(dir, 'index.html'))) {
    throw new Error(`${dir} is not a staged native web build (no motu-web.json, nor classpath.json / index.html) — stage it first`);
  }
  const cp = JSON.parse(readFileSync(join(dir, 'classpath.json'), 'utf8'));
  const blobs = new Map(); // hash -> { bytes } | { file, start, end }
  let bytes = 0;

  /** A tree of [name, absolute path] pairs; its hash. */
  const tree = (entries) => {
    const files = {};
    for (const [name, file] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
      const { size, parts } = partsOf(realpathSync(file));
      for (const p of parts) blobs.set(p.hash, p);
      files[name] = { size, parts: parts.map((p) => p.hash) };
      bytes += size;
    }
    const json = Buffer.from(JSON.stringify({ motu: TREE_FORMAT, part: PART, files }));
    const h = sha256(json);
    blobs.set(h, { bytes: json });
    return h;
  };

  // A served path (`/app/h/<hash>/cp/x.jar`, `/h/<hash>/native`, `/app/android-all/x.jar`) → the staged file.
  const staged = (served) => join(dir, served.replace(/^\/app\//, '/').replace(/^\/h\/[0-9a-f]+\//, '/'));
  // With its `.gz` beside it when the build has one (the page fetches the boot archive compressed).
  const oneFile = (served) => {
    const file = staged(served);
    const name = file.split('/').pop();
    const entries = [[name, file]];
    if (existsSync(`${file}.gz`)) entries.push([`${name}.gz`, `${file}.gz`]);
    return `/__motu_tree/${tree(entries)}/${name}`;
  };

  const classpath = cp.classpath.map((p) => `/app${oneFile(p)}`);
  const androidAll = `/app${oneFile(cp.androidAll)}`;
  const bootClasses = cp.bootClasses ? `/app${oneFile(cp.bootClasses)}` : null;
  const dirs = {};
  for (const [name, served] of Object.entries(cp.dirs ?? {})) {
    const at = staged(served);
    dirs[name] = `/__motu_tree/${tree(filesUnder(at).map((f) => [f, join(at, f)]))}`;
  }

  // The page's own tree: the page, what it fetches beside itself, and the app's resources (the JVM
  // reads them under -Dmotu.root, which the page sets from its own location).
  const classpathJson = Buffer.from(JSON.stringify({ ...cp, classpath, androidAll, dirs, bootClasses }, null, 2));
  const pageEntries = ['index.html', 'boot-ranges.json']
    .filter((f) => existsSync(join(dir, f)))
    .map((f) => [f, join(dir, f)]);
  // jvm/: the browser JVM's module and what it reads beside it; res/: the app's resources.
  for (const sub of ['jvm', 'res']) for (const f of existsSync(join(dir, sub)) ? filesUnder(join(dir, sub)) : []) pageEntries.push([`${sub}/${f}`, join(dir, sub, f)]);
  const pageFiles = {};
  for (const [name, file] of pageEntries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    const { size, parts } = partsOf(file);
    for (const p of parts) blobs.set(p.hash, p);
    pageFiles[name] = { size, parts: parts.map((p) => p.hash) };
    bytes += size;
  }
  const cpHash = sha256(classpathJson);
  blobs.set(cpHash, { bytes: classpathJson });
  pageFiles['classpath.json'] = { size: classpathJson.length, parts: [cpHash] };
  const sortedPage = Object.fromEntries(Object.entries(pageFiles).sort(([a], [b]) => (a < b ? -1 : 1)));
  const pageJson = Buffer.from(JSON.stringify({ motu: TREE_FORMAT, part: PART, files: sortedPage }));
  const page = sha256(pageJson);
  blobs.set(page, { bytes: pageJson });

  return {
    // The renderer, as the lagoon's native islands address it (packages/native-islands: a page, not ws:).
    rendererUrl: `/__motu_tree/${page}/index.html?native&bridge`,
    blobs,
    bytes,
  };
}

const read = (b) => {
  if (b.bytes) return b.bytes;
  const buf = Buffer.alloc(b.end - b.start);
  const fd = openSync(b.file, 'r');
  try {
    readSync(fd, buf, 0, buf.length, b.start);
  } finally {
    closeSync(fd);
  }
  return buf;
};

/** Send the blobs the host lacks. Returns { sent, reused, total, sentBytes }. */
export async function sendNativeWeb({ base, token, blobs, onProgress }) {
  const auth = token ? { authorization: `Bearer ${token}` } : {};
  const all = [...blobs.keys()];
  const missing = [];
  for (let i = 0; i < all.length; i += 500) {
    const ask = await fetch(`${base}/api/blobs/missing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify({ hashes: all.slice(i, i + 500) }),
    });
    if (!ask.ok) throw new Error(`host refused the chunk check (${ask.status}): ${(await ask.text()).slice(0, 200)}`);
    missing.push(...((await ask.json()).missing ?? []));
  }
  let sent = 0;
  let sentBytes = 0;
  const queue = [...missing];
  const worker = async () => {
    for (let h = queue.shift(); h; h = queue.shift()) {
      const gz = gzipSync(read(blobs.get(h)), { level: 1 });
      const res = await fetch(`${base}/api/blobs/${h}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', ...auth },
        body: gz,
      });
      if (!res.ok) throw new Error(`host refused part ${h.slice(0, 12)} (${res.status}): ${(await res.text()).slice(0, 200)}`);
      sent++;
      sentBytes += gz.length;
      onProgress?.(sent, missing.length, sentBytes);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { sent, reused: all.length - missing.length, total: all.length, sentBytes };
}

/**
 * The in-browser build the lagoon at [url] already runs: its renderer's address and every blob a new publish must
 * name to keep it. With [pageDir], the files of that folder take the place of the build's page plugin (`plugin=`, and
 * what lies beside it): what is new is in `blobs`, to send. The host prunes what no kept lagoon names, so the address alone would break with the old build.
 */
export async function publishedNativeWeb(url, pageDir = null) {
  const page = new URL(`${url.replace(/\/+$/, '')}/__motu_frame`);
  const get = async (at) => {
    const res = await fetch(at);
    if (!res.ok) throw new Error(`${at.href} answered ${res.status}`);
    return res.text();
  };
  const html = await get(page);
  const named = /__MOTU_NATIVE_URL__=("(?:[^"\\]|\\.)*")/.exec(html);
  const manifest = /\/__motu_assets\/([0-9a-f]{64})\//.exec(html)?.[1];
  if (!named || !manifest) throw new Error(`${url} runs no in-browser build`);
  const rendererUrl = JSON.parse(named[1]);
  const [, root, renderer] = /^\/__motu_tree\/([0-9a-f]{64})\/([^?]*)/.exec(rendererUrl) ?? [];
  if (!root) throw new Error(`${url} runs a renderer the host does not hold (${rendererUrl})`);
  const hashes = new Set([root]);
  // The lagoon's own manifest names each of its trees, so the host serves them beside its chunks.
  const tree = async (h) => JSON.parse(await get(new URL(`/__motu_assets/${manifest}/__native/${h}`, page)));
  const top = await tree(root);
  if (top.motu !== TREE_FORMAT) throw new Error(`${root.slice(0, 12)}: not ${TREE_FORMAT}`);
  // Its other trees are named by a file inside it (classpath.json), not by the tree.
  if (top.files['classpath.json'] && renderer === 'index.html') throw new Error(`${url} runs a build of many trees: publish it again from its directory (--native-web <dir>)`);
  const blobs = new Map();
  let at = rendererUrl;
  if (pageDir) {
    const plugin = new URL(rendererUrl, page).searchParams.get('plugin');
    const folder = plugin && `${renderer.split('/').slice(0, -1).concat(plugin.split('/').slice(0, -1)).join('/')}/`;
    if (!folder || !existsSync(join(pageDir, plugin.split('/').pop()))) throw new Error(`${pageDir} has no page plugin for this build (${plugin ?? 'it names none'})`);
    for (const name of filesUnder(pageDir)) {
      const { size, parts } = partsOf(join(pageDir, name));
      for (const p of parts) blobs.set(p.hash, p);
      top.files[folder + name] = { size, parts: parts.map((p) => p.hash) };
    }
    const json = Buffer.from(JSON.stringify(top));
    const h = sha256(json);
    blobs.set(h, { bytes: json });
    hashes.delete(root);
    hashes.add(h);
    at = rendererUrl.replace(root, h);
  }
  let bytes = 0;
  for (const f of Object.values(top.files)) {
    bytes += f.size;
    for (const h of f.parts) hashes.add(h);
    if (f.at) hashes.add(f.at); // a tree of this one file: its parts are the file's own
  }
  const libraries = /__MOTU_NATIVE_LIBRARIES__=(\{[^<]*?\})<\/script>/.exec(html);
  return { rendererUrl: at, hashes: [...hashes], bytes, blobs, libraries: libraries && JSON.parse(libraries[1]) };
}

/** The relative path of a staged build, for messages. */
export const shown = (dir, from = process.cwd()) => relative(from, dir) || '.';
