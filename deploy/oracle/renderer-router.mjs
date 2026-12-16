#!/usr/bin/env node
// Several native renderers behind the ONE tunnel the host has.
//
// The host forwards wss://<host>/__motu_renderer to the tunnel's end (renderer-tunnel.sh), and that is
// one port on this computer: one renderer, so one app. A renderer process runs one app's classpath, so
// a second published lagoon (another app) needs its own. The host forwards by PATH and keeps the query,
// so a lagoon published with `--native-server '/__motu_renderer?app=<name>'` asks for its app by name,
// and this router, at the tunnel's end, sends each connection to that app's renderer. No `app`: the
// default renderer, so lagoons published before keep working as they were.
//
//   node deploy/oracle/renderer-router.mjs <listen port> <default port> [<app>=<port> …]
//   node deploy/oracle/renderer-router.mjs 8786 8787 rooftop-inspect=8797
//   bash deploy/oracle/renderer-tunnel.sh ubuntu@<host> 8786
//
// It reads the request line only and then pipes bytes both ways, so the WebSocket handshake (and the
// renderer's own origin check) are the renderer's. Loopback only.
import { createServer, connect } from 'node:net';

const [listen, fallback, ...routes] = process.argv.slice(2);
if (!listen || !fallback) {
  console.error('usage: renderer-router.mjs <listen port> <default port> [<app>=<port> …]');
  process.exit(2);
}
const table = new Map(routes.map((r) => {
  const [app, port] = r.split('=');
  if (!app || !/^\d+$/.test(port ?? '')) { console.error(`renderer-router: not <app>=<port>: ${r}`); process.exit(2); }
  return [app, Number(port)];
}));

/** The renderer port a request line (`GET /__motu_renderer?app=x HTTP/1.1`) asks for; null: unknown app. */
export function portFor(requestLine) {
  const target = requestLine.split(' ')[1] ?? '/';
  const app = new URL(target, 'http://router').searchParams.get('app');
  if (!app) return Number(fallback);
  return table.get(app) ?? null;
}

createServer((client) => {
  let head = Buffer.alloc(0);
  const onData = (chunk) => {
    head = Buffer.concat([head, chunk]);
    const eol = head.indexOf('\r\n');
    if (eol < 0) {
      if (head.length > 8192) client.destroy();
      return;
    }
    client.off('data', onData);
    const line = head.subarray(0, eol).toString('latin1');
    const port = portFor(line);
    if (port == null) {
      client.end('HTTP/1.1 404 Not Found\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\nno renderer for that app\n');
      console.error(`renderer-router: no renderer for ${line}`);
      return;
    }
    const upstream = connect({ port, host: '127.0.0.1' }, () => {
      upstream.write(head);
      client.pipe(upstream);
      upstream.pipe(client);
    });
    const close = () => { client.destroy(); upstream.destroy(); };
    upstream.on('error', close);
    client.on('error', close);
    upstream.on('close', close);
    client.on('close', close);
  };
  client.on('data', onData);
  client.on('error', () => client.destroy());
}).listen(Number(listen), '127.0.0.1', () => {
  console.log(`renderer-router: :${listen} → default :${fallback}${[...table].map(([a, p]) => `, ${a} → :${p}`).join('')}`);
});
