// Line channels over what a node process can reach: a child's stdio, or a TCP socket. Kept out of the
// package's main entry so a page bundle never pulls in `node:net`.

import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { createInterface } from 'node:readline';

function fromStreams(readable, writable, onEnd, close) {
  const lines = [];
  const closes = [];
  let closed = false;
  const finish = (why) => { if (closed) return; closed = true; for (const cb of closes) cb(why); };
  createInterface({ input: readable }).on('line', (l) => { for (const cb of lines) cb(l); });
  onEnd(finish);
  return {
    send(line) { if (closed) throw new Error('channel closed'); writable.write(`${line}\n`); },
    onLine(cb) { lines.push(cb); },
    onClose(cb) { closes.push(cb); },
    close() { close(); finish('closed by motu'); },
  };
}

/**
 * Start the product as a child and speak the protocol on its stdin/stdout. Its stderr is kept (last
 * 40 lines) so a product that dies says why.
 */
export function spawnChannel(command, args = [], { cwd, env } = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const stderr = [];
  child.stderr.on('data', (d) => { stderr.push(...String(d).split('\n').filter(Boolean)); stderr.splice(0, Math.max(0, stderr.length - 40)); });
  const channel = fromStreams(
    child.stdout,
    child.stdin,
    (finish) => {
      child.on('exit', (code, signal) => finish(`the product exited (${signal ?? `code ${code}`})${stderr.length ? `:\n    ${stderr.slice(-8).join('\n    ')}` : ''}`));
      child.on('error', (e) => finish(`the product could not start: ${e.message}`));
    },
    () => { child.stdin.end(); child.kill('SIGTERM'); },
  );
  channel.child = child;
  return channel;
}

/** Connect to a product already listening on TCP. Resolves once connected; rejects if it cannot. */
export function connectChannel(host, port, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => { socket.destroy(); reject(new Error(`nothing answered on ${host}:${port} within ${timeoutMs}ms`)); }, timeoutMs);
    socket.once('error', (e) => { clearTimeout(timer); reject(e); });
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(fromStreams(socket, socket, (finish) => socket.on('close', () => finish(`the product closed ${host}:${port}`)), () => socket.end()));
    });
  });
}

/**
 * The PRODUCT's end over its own stdio: requests on stdin, answers on stdout. Anything the product
 * wants to print must then go to stderr — a stray line on stdout is dropped by motu's client, but it
 * is still noise on the wire.
 */
export function stdioChannel() {
  return fromStreams(process.stdin, process.stdout, (finish) => process.stdin.on('end', () => finish('motu closed stdin')), () => process.stdin.pause());
}
