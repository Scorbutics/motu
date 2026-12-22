#!/usr/bin/env node
// Serves the page cross-origin isolated (COOP same-origin, COEP require-corp: SharedArrayBuffer) and
// embeddable by another origin's page (CORP cross-origin), with the engine's module and font.
//
//   node serve.mjs [port=8791]
//     IOS_WASM_MODULE  the module (default: ../../../OpenSwiftUI/.build-wasm/debug/HeadlessWasmBrowser.wasm)
//     IOS_WASM_FONT    the font the engine measures with and the canvas draws with (default: DejaVu Sans)
//     HOST             the address to listen on (default 127.0.0.1)
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.wasm': 'application/wasm', '.json': 'application/json', '.ttf': 'font/ttf', '.png': 'image/png' };

export const defaults = {
  module: process.env.IOS_WASM_MODULE ?? resolve(HERE, '../../../OpenSwiftUI/.build-wasm/debug/HeadlessWasmBrowser.wasm'),
  font: process.env.IOS_WASM_FONT ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
};

/**
 * A server for `root` (default: the page) with `/module/HeadlessWasmBrowser.wasm` and
 * `/font/DejaVuSans.ttf`; `isolated: false` leaves out COOP/COEP (to see the page refuse to start).
 */
export function serve({ port = 8791, host = '127.0.0.1', root = join(HERE, 'page'), module = defaults.module, font = defaults.font, isolated = true } = {}) {
  const mounts = { '/module/HeadlessWasmBrowser.wasm': module, '/font/DejaVuSans.ttf': font };
  const server = createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = mounts[url];
    if (!file) {
      file = normalize(join(root, url === '/' ? '/index.html' : url));
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    }
    let st;
    try { st = statSync(file); } catch { res.writeHead(404).end(); return; }
    if (st.isDirectory()) { res.writeHead(404).end(); return; }
    if (isolated) {
      res.setHeader('cross-origin-opener-policy', 'same-origin');
      res.setHeader('cross-origin-embedder-policy', 'require-corp');
    }
    res.setHeader('cross-origin-resource-policy', 'cross-origin');
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.setHeader('content-length', st.size);
    res.setHeader('cache-control', 'no-cache');
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(port, host, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 8791);
  const host = process.env.HOST ?? '127.0.0.1';
  await serve({ port, host });
  console.log(`http://${host}:${port}/  (module ${defaults.module})`);
}
