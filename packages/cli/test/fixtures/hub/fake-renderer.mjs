#!/usr/bin/env node
// A stand-in renderer for the hub's tests: listens on MOTU_RENDERER_PORT, prints MOTU_RENDERER_READY,
// answers any text frame with {"type":"ready","app":<FAKE_APP>,"port":<its port>}, exits on a shutdown
// that carries MOTU_RENDERER_TOKEN, keeps a snapshot (a folder) on `snapshot` with it, says the one it
// started from (MOTU_RENDERER_SNAPSHOT), and on "crash" exits at once. FAKE_FAIL=1: exits before it is ready.
// MOTU_RENDERER_SPARE=1: waits as a spare (Spare.kt's line protocol) for MOTU_ASSIGN / MOTU_STOP with the
// token, then starts from the snapshot it was given; FAKE_NO_SPARE=1: ignores that, as an old script would.
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const port = Number(process.env.MOTU_RENDERER_PORT);
let snapshot = process.env.MOTU_RENDERER_SNAPSHOT || null;
if (process.env.FAKE_FAIL) { console.error('fake renderer: BUILD FAILED'); process.exit(3); }
const frame = (text) => { const b = Buffer.from(text); return Buffer.concat([Buffer.from([0x81, b.length < 126 ? b.length : 126, ...(b.length < 126 ? [] : [b.length >> 8, b.length & 255])]), b]); };
function unmask(buf) {
  let len = buf[1] & 127, off = 2;
  if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
  const mask = buf.subarray(off, off + 4); off += 4;
  const out = Buffer.alloc(len);
  for (let i = 0; i < len; i++) out[i] = buf[off + i] ^ mask[i % 4];
  return out.toString();
}
if (process.env.MOTU_RENDERER_SPARE && !process.env.FAKE_NO_SPARE) {
  console.log('> Task :app:testDebugUnitTest');
  snapshot = await new Promise((assigned) => {
    const waiting = createServer((sock) => {
      let line = '';
      sock.on('data', (d) => {
        line += d;
        if (!line.includes('\n')) return;
        const [verb, token, name = ''] = line.trim().split(' ');
        if (token !== process.env.MOTU_RENDERER_TOKEN) return void sock.end('REFUSED\n');
        sock.write('OK\n');
        sock.on('end', () => {
          sock.end();
          if (verb === 'MOTU_STOP') process.exit(0);
          waiting.close(() => assigned(name || null));
        });
      });
    }).listen(port, '127.0.0.1', () => console.log(`MOTU_RENDERER_SPARE port=${port} waiting for a state`));
  });
  console.log(`MOTU_RENDERER_STEP snapshot Restored snapshot "${snapshot}"`);
}
createServer((sock) => {
  let shaken = false;
  sock.on('data', (d) => {
    if (!shaken) {
      const key = /Sec-WebSocket-Key: (.+)\r\n/i.exec(d.toString())[1].trim();
      const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      shaken = true;
      return;
    }
    if ((d[0] & 15) === 8) return sock.end();
    const m = JSON.parse(unmask(d));
    if (m.type === 'crash') process.exit(9);
    if (m.type === 'snapshot') {
      if (m.token !== process.env.MOTU_RENDERER_TOKEN) return sock.write(frame(JSON.stringify({ type: 'error', seq: m.seq, message: 'refused' })));
      const path = join(process.env.MOTU_SNAPSHOTS, process.env.FAKE_APP, m.name);
      mkdirSync(path, { recursive: true });
      return sock.write(frame(JSON.stringify({ type: 'settled', seq: m.seq, snapshot: { name: m.name, path, files: 0, bytes: 0 } })));
    }
    if (m.type === 'shutdown') {
      if (m.token && m.token === process.env.MOTU_RENDERER_TOKEN) process.exit(0);
      return sock.write(frame(JSON.stringify({ type: 'error', message: 'refused' })));
    }
    sock.write(frame(JSON.stringify({ type: 'ready', app: process.env.FAKE_APP, port, snapshot, pid: process.pid })));
  });
  sock.on('error', () => {});
}).listen(port, '127.0.0.1', async () => {
  // FAKE_STEPS=1: a start that takes a while and says where it is, as the real one does.
  if (process.env.FAKE_STEPS) {
    const pause = () => new Promise((r) => setTimeout(r, 150));
    for (const line of ['> Task :app:testDebugUnitTest', 'MOTU_RENDERER_STEP snapshot Restoring snapshot "demo"',
      'MOTU_RENDERER_STEP snapshot Restored snapshot "demo": 12 files in 3 ms', 'MOTU_RENDERER_STEP host']) { await pause(); console.log(line); }
    await pause();
  }
  console.log(`MOTU_RENDERER_READY port=${port}`);
});
