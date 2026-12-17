#!/usr/bin/env node
// A static server with HTTP Range support (CheerpJ fetches /app/ jars in ranges) that follows symlinks
// and logs how many bytes it actually sent — the spike's "download size".
//   node serve.mjs [dir=../build/web] [port=8790]      HOST=0.0.0.0 to serve the LAN (default: this machine only)
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(process.argv[2] ?? (process.env.MOTU_APP_ROOT ? join(process.env.MOTU_APP_ROOT, 'motu/android/build/web') : ''));
if (!process.argv[2] && !process.env.MOTU_APP_ROOT) { console.error('serve.mjs <staged dir> [port]  (or MOTU_APP_ROOT=<app>)'); process.exit(2); }
const PORT = Number(process.argv[3] ?? 8790);
const HOST = process.env.HOST ?? '127.0.0.1';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.jar': 'application/java-archive' };
let sent = 0;
const perFile = new Map();
// Every request since the page was last loaded, in order: with no stacks in a browser JVM, WHAT it
// fetched last is the best clue to where it is.
let log = [];
let t0 = Date.now();

createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (url === '/' || url === '/index.html') { sent = 0; perFile.clear(); log = []; t0 = Date.now(); }
  if (url === '/__log') {
    res.setHeader('content-type', 'text/plain');
    res.end(log.join('\n'));
    return;
  }
  if (url === '/__bytes') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ sent, files: Object.fromEntries([...perFile].sort((a, b) => b[1] - a[1]).slice(0, 25)) }));
    return;
  }
  const file = normalize(join(ROOT, url === '/' ? '/index.html' : url));
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  let st;
  try { st = statSync(file); } catch { res.writeHead(404).end(); return; }
  if (st.isDirectory()) { res.writeHead(404).end(); return; }
  res.setHeader('accept-ranges', 'bytes');
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  // Caching, so a second boot does not download the renderer again (192 MB on the first): every file
  // carries a validator (size + mtime) and is revalidated — an unchanged one costs a bodiless 304, a
  // restaged one is sent again, so a rebuild is never served stale. A file whose NAME is its version
  // (android-all-instrumented-<sdk>-robolectric-<build>-i<n>.jar), or whose path is its content's hash
  // (/h/…), never changes: the browser keeps it.
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  res.setHeader('etag', etag);
  res.setHeader('last-modified', st.mtime.toUTCString());
  // /h/<hash>/…: a content-addressed copy (stage.mjs) — the browser keeps it, never asks again.
  const immutable = url.startsWith('/h/') || /android-all-instrumented-\d+-robolectric-\d+-\d+-i\d+\.jar$/.test(file);
  res.setHeader('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  const ifRange = req.headers['if-range'];
  if (req.headers['if-none-match'] === etag && !(req.headers.range && ifRange && ifRange !== etag)) {
    log.push(`${Date.now() - t0}ms ${url} 304`);
    res.writeHead(304).end();
    return;
  }
  let start = 0, end = st.size - 1, status = 200;
  // A range asked `If-Range` a version that is no longer this file's: the whole file instead.
  const stale = req.headers['if-range'] && req.headers['if-range'] !== etag;
  const m = stale ? null : /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (m) {
    if (m[1] === '') { start = Math.max(0, st.size - Number(m[2])); } else { start = Number(m[1]); if (m[2] !== '') end = Math.min(Number(m[2]), st.size - 1); }
    if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }).end(); return; }
    status = 206;
    res.setHeader('content-range', `bytes ${start}-${end}/${st.size}`);
  }
  res.setHeader('content-length', end - start + 1);
  res.writeHead(status);
  if (req.method === 'HEAD') { res.end(); return; }
  sent += end - start + 1;
  log.push(`${Date.now() - t0}ms ${url} ${start}-${end}`);
  perFile.set(url, (perFile.get(url) ?? 0) + end - start + 1);
  createReadStream(file, { start, end }).pipe(res);
}).listen(PORT, HOST, () => console.log(`serving ${ROOT} on http://${HOST}:${PORT}`));
