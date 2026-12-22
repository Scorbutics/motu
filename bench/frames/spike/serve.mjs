#!/usr/bin/env node
// Serves the drawing spike (index.html) on 127.0.0.1, cross-origin isolated (COOP/COEP), with:
//   GET  /frames/<scenario>  the scenario's recorded frames (MOTU_BENCH_RECORD's <dir>/<scenario>/*.bin), concatenated
//   GET  /scenarios          the scenarios recorded
//   GET  /font/Inter.ttf     the font the engine measured with (OPENSWIFTUI_FONT)
//   GET  /engine/HeadlessWasmBench.wasm  the engine benchmark's module (ENGINE_WASM; engine.html runs it)
//   POST /result             a run's timings, appended to <results.jsonl>
//
//   node serve.mjs <frames-dir> <results.jsonl> [port]
// A phone reaches it with `adb reverse tcp:<port> tcp:<port>` and http://localhost:<port>/?auto
import { createServer } from 'node:http';
import { readFileSync, readdirSync, appendFileSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const [framesDir, resultsFile, portArg] = process.argv.slice(2);
if (!framesDir || !resultsFile) { console.error('usage: serve.mjs <frames-dir> <results.jsonl> [port]'); process.exit(2); }
const port = Number(portArg ?? 8920);
const root = new URL('.', import.meta.url).pathname;
const font = process.env.OPENSWIFTUI_FONT ?? '/mnt/dev/toolchains/fonts/InterVariable.ttf';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.ttf': 'font/ttf' };
const cache = new Map();

function framesOf(name) {
  if (cache.has(name)) return cache.get(name);
  const dir = join(framesDir, name);
  const files = readdirSync(dir).filter((f) => f.endsWith('.bin')).sort();
  const parts = files.map((f) => readFileSync(join(dir, f)));
  const out = Buffer.alloc(4 + parts.reduce((n, p) => n + 4 + p.length, 0));
  out.writeUInt32LE(parts.length, 0);
  let at = 4;
  for (const p of parts) { out.writeUInt32LE(p.length, at); p.copy(out, at + 4); at += 4 + p.length; }
  cache.set(name, out);
  return out;
}

createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cache-Control', 'no-store');
  const url = new URL(req.url, 'http://x');
  const send = (code, type, body) => { res.writeHead(code, { 'content-type': type }); res.end(body); };
  try {
    if (req.method === 'POST' && url.pathname === '/result') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        appendFileSync(resultsFile, JSON.stringify(JSON.parse(body)) + '\n');
        const parsed = JSON.parse(body);
        if (parsed.engine) { console.log(`engine run: exit ${parsed.code}, ${parsed.lines.length} frames, ${parsed.ua}`); send(204, 'text/plain', ''); return; }
        const s = parsed.summary;
        console.log(s ? `${s.mode} ${s.scenario} @${s.dpr} ${s.renderer}: cpu p95 ${s.cpu[1].toFixed(1)} ms, interval p95 ${s.interval[1].toFixed(1)} ms, dropped ${s.dropped}` : 'run done');
        send(204, 'text/plain', '');
      });
      return;
    }
    if (url.pathname === '/scenarios') return send(200, 'application/json', JSON.stringify(readdirSync(framesDir).filter((d) => statSync(join(framesDir, d)).isDirectory()).sort()));
    if (url.pathname.startsWith('/frames/')) return send(200, 'application/octet-stream', framesOf(decodeURIComponent(url.pathname.slice(8))));
    // The engine's wasm module (HeadlessWasmBench), from ENGINE_WASM.
    if (url.pathname === '/engine/HeadlessWasmBench.wasm') return send(200, 'application/wasm', readFileSync(process.env.ENGINE_WASM ?? 'HeadlessWasmBench.wasm'));
    if (url.pathname === '/font/Inter.ttf') return send(200, 'font/ttf', readFileSync(font));
    const path = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(root)) return send(403, 'text/plain', 'no');
    send(200, types[extname(path)] ?? 'application/octet-stream', readFileSync(path));
  } catch (e) {
    send(404, 'text/plain', String(e.message));
  }
}).listen(port, '127.0.0.1', () => console.log(`drawing spike on http://localhost:${port}/?auto`));
