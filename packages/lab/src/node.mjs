// Line channels over what a node process can reach: a child's stdio, or a TCP socket. Kept out of the
// package's main entry so a page bundle never pulls in `node:net`.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renameSync, writeFileSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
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
  channel.exited = new Promise((r) => child.once('exit', (code, signal) => r(signal ?? `code ${code}`)));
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

/**
 * The PRODUCT's end over TCP, for one whose stdout is its own (a server's logs): listens on 127.0.0.1,
 * on `MOTU_LAB_PORT` (0: any), and announces the port in the file `MOTU_LAB_PORT_FILE` names, as the
 * other adapters' `listen` does.
 * @returns {Promise<{ port: number, close(): void }>}
 */
export function listen(lab, { port = Number(process.env.MOTU_LAB_PORT ?? 0), portFile = process.env.MOTU_LAB_PORT_FILE } = {}) {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => {
      socket.on('error', () => socket.destroy()); // motu went away; `close` follows
      lab.serve(fromStreams(socket, socket, (finish) => socket.on('close', () => finish('motu disconnected')), () => socket.end()));
    });
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const { port: got } = server.address();
      // Renamed into place: motu reads the file as soon as it exists.
      if (portFile) { writeFileSync(`${portFile}.tmp`, String(got)); renameSync(`${portFile}.tmp`, portFile); }
      resolve({ port: got, close: () => server.close() });
    });
  });
}

/**
 * Start the product fresh and speak the protocol over TCP: the product listens on 127.0.0.1 and
 * announces its port in the file `MOTU_LAB_PORT_FILE` names (the Ruby adapter does). For a product
 * that owns its stdio — a game whose terminal reads stdin and prints to stdout — and still wants a
 * fresh process per run. Closing the channel stops the product. `output`: a file to add what it prints to.
 */
const ADAPTERS = fileURLToPath(new URL('../adapters', import.meta.url)).replace(/\/$/, '');
/** Where motu's product adapters live (MOTU_LAB_ADAPTERS), for whatever starts a product to serve its lab. */
export const LAB_ADAPTERS = ADAPTERS;

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

export async function spawnTcpChannel(command, args = [], { cwd, env, timeoutMs = 60000, output } = {}) {
  const { appendFileSync, mkdtempSync, readFileSync, existsSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'motu-lab-'));
  const portFile = join(dir, 'port');
  let child;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    process.off('exit', stop);
    for (const s of SIGNALS) process.off(s, onSignal);
    try { process.kill(-child?.pid, 'SIGTERM'); } catch { /* gone */ }
    rmSync(dir, { recursive: true, force: true });
  };
  // Its own process group also means a Ctrl-C meant for motu never reaches it: motu passes it on, then
  // ends as it would have.
  const onSignal = (signal) => { stop(); if (!process.listenerCount(signal)) process.kill(process.pid, signal); };
  // Before the product starts: a signal between the two would end motu alone.
  process.on('exit', stop);
  for (const s of SIGNALS) process.on(s, onSignal);
  child = spawn(command, args, {
    cwd,
    // MOTU_LAB_ADAPTERS: where motu's in-process adapters live (`ruby/motu_lab.rb`), so a product loads
    // the one that matches the motu driving it rather than a copy of its own.
    env: { ...process.env, ...env, MOTU_LAB: '1', MOTU_LAB_PORT: '0', MOTU_LAB_PORT_FILE: portFile, MOTU_LAB_ADAPTERS: ADAPTERS },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // its own process group, so stopping it stops what it started (a launcher script's game)
  });
  const log = [];
  const keep = (d) => { if (output) appendFileSync(output, d); log.push(...String(d).split('\n').filter(Boolean)); log.splice(0, Math.max(0, log.length - 40)); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  let exited = null;
  child.on('exit', (code, signal) => { exited = signal ?? `code ${code}`; });
  const tail = () => (log.length ? `:\n    ${log.slice(-8).join('\n    ')}` : '');
  const until = Date.now() + timeoutMs;
  while (!existsSync(portFile)) {
    if (exited) { stop(); throw new Error(`the product exited (${exited}) before it listened${tail()}`); }
    if (Date.now() > until) { stop(); throw new Error(`the product did not announce a port within ${timeoutMs}ms${tail()}`); }
    await new Promise((r) => setTimeout(r, 50));
  }
  const port = Number(readFileSync(portFile, 'utf8'));
  let channel;
  try {
    channel = await connectChannel('127.0.0.1', port);
  } catch (e) {
    stop();
    throw e;
  }
  const close = channel.close.bind(channel);
  channel.close = () => { close(); stop(); };
  channel.onClose(() => stop());
  channel.child = child;
  channel.port = port;
  // Settles once the process motu started has ended (a tracer flushes its output on the way out).
  channel.exited = exited ? Promise.resolve(exited) : new Promise((r) => child.once('exit', (code, signal) => r(signal ?? `code ${code}`)));
  return channel;
}
