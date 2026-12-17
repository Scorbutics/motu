// motu's side of the wire: one JSON message per line, each request with an `id` its answer echoes.
//
// TWO KINDS OF FAILURE, kept apart because they mean opposite things to an agent. A `LabRefusal` is the
// PRODUCT answering — "no such state", "bad params", "that needs reset" — and is evidence. A
// `LabUnreachable` is the WIRE giving out — the process died, the socket closed, nothing answered in
// time — and is not evidence about the product at all: the check could not run (exit 2), retry, do
// not repair.

import { readManifest } from './manifest.mjs';

export class LabRefusal extends Error {
  constructor(verb, error) {
    super(`${verb}: ${error?.message ?? error?.code ?? 'refused'}`);
    this.name = 'LabRefusal';
    this.code = error?.code ?? 'failed';
    this.param = error?.param;
    this.verb = verb;
  }
}

export class LabUnreachable extends Error {
  constructor(message) {
    super(message);
    this.name = 'LabUnreachable';
  }
}

/**
 * A line channel: `send(line)`, `onLine(cb)`, `onClose(cb)`, `close()`. The runtime-specific helpers
 * (stdio, TCP, an in-process pair) all produce one; the client never knows which it has.
 * @typedef {{ send(line: string): void, onLine(cb: (line: string) => void): void, onClose(cb: (why?: string) => void): void, close(): void }} LineChannel
 */

export class LabClient {
  /** @param {LineChannel} channel */
  constructor(channel, { timeoutMs = 10000 } = {}) {
    this.channel = channel;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.closed = null;
    this.manifest = null;
    channel.onLine((line) => this.#receive(line));
    channel.onClose((why) => {
      this.closed = why || 'the product closed the connection';
      for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(new LabUnreachable(this.closed)); }
      this.pending.clear();
    });
  }

  #receive(line) {
    if (!line.trim()) return;
    let msg;
    // A line that is not JSON is the product printing to the channel it was given for the protocol
    // (PSDK's terminal prints its prompt on stdout). Not an answer; dropped, never fatal.
    try { msg = JSON.parse(line); } catch { return; }
    if (msg && msg.event) { for (const l of this.listeners) l(msg); return; }
    const waiting = this.pending.get(msg?.id);
    if (!waiting) return;
    this.pending.delete(msg.id);
    clearTimeout(waiting.timer);
    if (msg.ok) waiting.resolve(msg);
    else waiting.reject(new LabRefusal(waiting.verb, msg.error));
  }

  /** Send a verb, resolve with the answer, reject with LabRefusal or LabUnreachable. */
  request(verb, args = {}, { timeoutMs = this.timeoutMs } = {}) {
    if (this.closed) return Promise.reject(new LabUnreachable(this.closed));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new LabUnreachable(`${verb}: no answer within ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, verb });
      try {
        this.channel.send(JSON.stringify({ id, verb, ...args }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new LabUnreachable(`${verb}: could not send — ${e.message}`));
      }
    });
  }

  async describe() {
    const answer = await this.request('describe');
    this.manifest = readManifest(answer.manifest);
    return this.manifest;
  }

  enter(state, params = {}, opts) { return this.request('enter', { state, params }, opts); }
  fire(action, params = {}, opts) { return this.request('fire', { action, params }, opts); }
  advance(n, opts) { return this.request('advance', { n }, opts); }
  reset(opts) { return this.request('reset', {}, opts); }
  async read(fact, opts) { return (await this.request('read', { fact }, opts)).value; }
  subscribe(fact, opts) { return this.request('subscribe', { fact }, opts); }
  unsubscribe(fact, opts) { return this.request('unsubscribe', { fact }, opts); }

  /** Pushed facts: `{ event: 'fact', fact, value, at? }`. Returns an unsubscribe-the-listener function. */
  onEvent(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }

  close() { try { this.channel.close(); } catch { /* already gone */ } }
}
