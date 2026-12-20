// A CHUNKED lagoon, as the host stores and serves it.
//
// `motu lagoon publish --remote` (and a pushed draft) sends a MANIFEST rather than one self-contained
// page: the page's HTML, and each file it loads named by the sha256 of its content. The chunks
// themselves arrive first, as blobs, so an edit in one region costs that region's chunk.
//
//   { "motu": "lagoon-manifest/1", "html": "<fragment>", "files": { "region-members.js": "<sha256>" } }
//
// The page's references read `__MOTU_ASSETS__/<file>`; serving fills that with
// `/__motu_assets/<manifest hash>`, and that route answers each file from the manifest. The address is
// keyed by the manifest's content, so it can be cached forever, and a `latest` page that moves on
// never mixes chunks from two builds. The CLI side is `packages/cli/src/lib/lagoon-bundle.mjs`; the
// format strings below must match it.

export const MANIFEST_FORMAT = 'lagoon-manifest/1';
export const MANIFEST_TYPE = 'application/vnd.motu.lagoon+json';
export const ASSETS_PLACEHOLDER = '__MOTU_ASSETS__';

const HASH = /^[0-9a-f]{64}$/;
const NAME = /^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]*$/;

/** The manifest in these bytes, or null when they are a single-file page (or not a manifest). */
export function parseManifest(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes), 'utf8');
  // Cheap test first: a page is HTML and never starts with `{`.
  let i = 0;
  while (i < buf.length && (buf[i] === 0x20 || buf[i] === 0x0a || buf[i] === 0x0d || buf[i] === 0x09)) i++;
  if (buf[i] !== 0x7b) return null;
  let m;
  try {
    m = JSON.parse(buf.toString('utf8'));
  } catch {
    return null;
  }
  if (!m || m.motu !== MANIFEST_FORMAT || typeof m.html !== 'string' || !m.files || typeof m.files !== 'object') return null;
  for (const [name, h] of Object.entries(m.files)) {
    if (!NAME.test(name) || name.includes('..') || typeof h !== 'string' || !HASH.test(h)) return null;
  }
  return { html: m.html, files: m.files };
}

/** The page of a manifest, with its chunks' address filled in. */
export function manifestPage(manifest, manifestHash) {
  return manifest.html.split(ASSETS_PLACEHOLDER).join(`/__motu_assets/${manifestHash}`);
}

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
  mp4: 'video/mp4',
  webm: 'video/webm',
};
export const contentTypeOf = (name) => TYPES[String(name).split('.').pop().toLowerCase()] ?? 'application/octet-stream';

// A FILE TREE: a directory of files, each stored as content-addressed parts, served whole or by byte
// range at `/__motu_tree/<tree hash>/<path>`. What a lagoon that runs an app IN the browser needs: the
// Android renderer's web build is ~200 files, some far over a chunk's size (the framework jar is
// 215 MB), read by a JVM that asks for byte ranges and resolves its siblings by relative path.
//
//   { "motu": "file-tree/1", "part": 16777216, "files": { "cp/x.jar": { "size": 123, "parts": ["<sha256>", …] } } }
//
// Two optional marks on a file, for a renderer published as one directory (cli lib/native-web.mjs):
//   "encoding": "br" | "gzip"   its parts hold the file COMPRESSED: served whole with Content-Encoding,
//                               so the browser decodes it (a 363 MB snapshot travels as 64 MB)
//   "isolate": true             a page that runs threads: served with Document-Isolation-Policy, so it
//                               gets SharedArrayBuffer inside a lagoon that is not cross-origin isolated
//   "at": "<tree hash>"         the same file as the only file of another tree, whose address is its
//                               content: served as a permanent redirect there, so every build holding
//                               these bytes (a JVM, a JDK, a jar) shares one copy in the viewer's cache
//
// Every part but a file's last is exactly `part` bytes. The tree is itself a chunk, so its address is
// its content: a tree that did not change keeps its URL across publishes, and a browser its cache.
export const TREE_FORMAT = 'file-tree/1';
const ENCODINGS = new Set(['br', 'gzip']);

/** The tree in these bytes, or null. */
export function parseTree(bytes) {
  let t;
  try {
    t = JSON.parse(Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes));
  } catch {
    return null;
  }
  if (!t || t.motu !== TREE_FORMAT || !Number.isInteger(t.part) || t.part <= 0 || !t.files || typeof t.files !== 'object') return null;
  for (const [name, f] of Object.entries(t.files)) {
    if (!NAME.test(name) || name.includes('..')) return null;
    if (!f || !Number.isInteger(f.size) || f.size < 0 || !Array.isArray(f.parts)) return null;
    if (f.parts.length !== Math.max(1, Math.ceil(f.size / t.part)) || !f.parts.every((h) => typeof h === 'string' && HASH.test(h))) return null;
    if (f.encoding !== undefined && !ENCODINGS.has(f.encoding)) return null;
    if (f.isolate !== undefined && typeof f.isolate !== 'boolean') return null;
    if (f.at !== undefined && (typeof f.at !== 'string' || !HASH.test(f.at))) return null;
  }
  return t;
}

/**
 * One `Range: bytes=…` header against a file of `size` bytes: [start, end) to send, `null` for the whole
 * file (no header, or one this does not honour — several ranges), or `false` when it cannot be satisfied.
 */
export function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0) return false;
    start = Math.max(0, size - n);
    end = size;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size : Math.min(size, Number(m[2]) + 1);
  }
  if (start >= size || start >= end) return false;
  return [start, end];
}
