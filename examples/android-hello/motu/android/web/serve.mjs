#!/usr/bin/env node
// A static server with HTTP Range support (CheerpJ fetches /app/ jars in ranges) that follows symlinks
// and logs how many bytes it actually sent — the spike's "download size".
//   node serve.mjs [dir=../build/web] [port=8790]      HOST=0.0.0.0 to serve the LAN (default: this machine only)
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../build/web'));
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
  res.setHeader('cache-control', 'no-store');
  let start = 0, end = st.size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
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
