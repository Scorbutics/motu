// The PRODUCT's side, for a JavaScript runtime: register handlers, and the manifest is built from them.
//
// NO SECOND COPY. `describe` answers with exactly what was registered — the manifest is never a list
// kept beside the handlers, so it cannot drift from them. A Ruby or Kotlin adapter does the same with
// the same messages; this one is also the reference the protocol's tests run against.
//
// BETWEEN FRAMES. A game applies a command on its loop, not when a socket happens to deliver it. With
// `frameDriven: true` requests are queued and handled only in `lab.frame()`, which the host calls once
// per frame at a point where state is coherent (PSDK's terminal uses `post_update_internal` for the
// same reason) — and `settled` conditions are re-checked there too. Without it, requests are handled
// as they arrive and settling is polled on a timer, which is right for an app with no loop of its own.

import { readManifest, PROTOCOL, VERBS } from './manifest.mjs';
import { check, parseType } from './types.mjs';

/** Thrown by a handler to refuse: the params were well-typed and this product still cannot do it. */
export class Refuse extends Error {
  constructor(message, param) { super(message); this.name = 'Refuse'; this.param = param; }
}

/**
 * @param {object} o
 * @param {() => void} [o.onDescribe]  called before each `describe`: a product whose vocabulary depends
 *   on what is loaded (the web lagoon: the mounted region's keys and slots) registers it here.
 * @param {(name: string) => ({ type: any, read: () => any } | null)} [o.resolveFact]  an OPEN family of
 *   facts (`render.<slot>`): a name not registered is asked of this before it is refused as unknown.
 * @param {object | (() => object)} [o.endpoints]  the product's own addresses, `{ site: 'http://…' }` or
 *   `{ api: { url, health } }`: motu asks them before judging. A function when a port is known only later.
 * @param {object} [o.world]  what is real around the product here: `{ name: { is, note?, calls? } }`
 */
export function createLab({ product, frameDriven = false, frame = null, settleDeadlineMs = 5000, pollMs = 16, onDescribe = null, resolveFact = null, endpoints = null, world = null } = {}) {
  const states = new Map();
  const actions = new Map();
  const facts = new Map();
  let resetFn = null;
  let advanceFn = null;
  const queue = [];
  const settling = [];
  const peers = new Set(); // each with its own `watching`: fact -> last JSON sent to it
  const reading = new Set(); // facts whose async read a push is waiting for
  let pollTimer = null;

  const at = () => (frame ? { at: frame() } : {});

  const lab = {
    /** `note`: one line for a person, what this state or action is. */
    state(name, params, enter, { note } = {}) { states.set(name, { params, note, $params: parseType({ record: params }), enter }); return lab; },
    /** `calls`: the outside calls it changes the answers of. `setting`: the fact that says what it was last set to. */
    action(name, params, fire, { note, calls, setting } = {}) { actions.set(name, { params, note, calls, setting, $params: parseType({ record: params }), fire }); return lab; },
    fact(name, type, read, { push = false } = {}) { facts.set(name, { type, $type: parseType(type), read, push }); return lab; },
    reset(fn) { resetFn = fn; return lab; },
    advance(fn) { advanceFn = fn; return lab; },

    manifest() {
      const capabilities = [];
      if (resetFn) capabilities.push('reset');
      if (advanceFn) capabilities.push('advance');
      if (frame) capabilities.push('frames');
      const raw = {
        protocol: PROTOCOL,
        product,
        states: Object.fromEntries([...states].map(([k, s]) => [k, { params: s.params, ...(s.note ? { note: s.note } : {}) }])),
        actions: Object.fromEntries([...actions].map(([k, a]) => [k, { params: a.params, ...(a.note ? { note: a.note } : {}), ...(a.calls ? { calls: a.calls } : {}), ...(a.setting ? { setting: a.setting } : {}) }])),
        facts: Object.fromEntries([...facts].map(([k, f]) => [k, { type: f.type, ...(f.push ? { push: true } : {}) }])),
        capabilities,
        ...(endpoints ? { endpoints: typeof endpoints === 'function' ? endpoints() : endpoints } : {}),
        ...(world ? { world } : {}),
      };
      readManifest(raw); // a product whose registrations are not a usable manifest finds out at startup
      return raw;
    },

    /** Attach a line channel (the product's end). Answers go back on the channel the request came from. */
    serve(channel) {
      // A handler may outlive whoever asked: an answer nobody is left to read is dropped.
      const peer = { watching: new Map(), send: (msg) => { if (peers.has(peer)) channel.send(JSON.stringify(msg)); } };
      peers.add(peer);
      channel.onLine((line) => {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (frameDriven) queue.push([peer, msg]);
        else void handle(peer, msg);
      });
      channel.onClose?.(() => peers.delete(peer));
      if (!frameDriven && !pollTimer) {
        pollTimer = setInterval(() => { checkSettling(); pushChanges(); }, pollMs);
        pollTimer.unref?.();
      }
      return lab;
    },

    /** Frame-driven hosts call this once per frame, between updates. */
    frame() {
      while (queue.length) { const [peer, msg] = queue.shift(); void handle(peer, msg); }
      checkSettling();
      pushChanges();
    },

    close() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; peers.clear(); },
  };

  const answer = (peer, id, body) => peer.send({ id, ok: true, ...at(), ...body });
  const refuse = (peer, id, code, message, param) => peer.send({ id, ok: false, error: { code, message, ...(param ? { param } : {}) } });

  function checkSettling() {
    for (let i = settling.length - 1; i >= 0; i--) {
      const s = settling[i];
      if (s.asking) { if (Date.now() > s.deadline) unsettled(s); continue; }
      let done;
      try { done = s.until(); } catch (e) { settleThrew(s, e); continue; }
      // An async condition: a promise is not an answer, what it resolves to is.
      if (typeof done?.then === 'function') {
        s.asking = true;
        done.then((v) => { s.asking = false; settleRead(s, v); }, (e) => settleThrew(s, e));
      } else settleRead(s, done);
    }
  }
  /** Out of the list, once: a late async condition finds its request already answered. */
  function unlist(s) {
    const i = settling.indexOf(s);
    if (i >= 0) settling.splice(i, 1);
    return i >= 0;
  }
  function settleRead(s, done) {
    if (done) { if (unlist(s)) answer(s.peer, s.id, {}); } else if (Date.now() > s.deadline) unsettled(s);
  }
  function settleThrew(s, e) {
    if (!unlist(s)) return;
    // What the product learns only once it runs is a refusal all the same.
    if (e instanceof Refuse) refuse(s.peer, s.id, 'refused', e.message, e.param);
    else refuse(s.peer, s.id, 'failed', `settled check threw: ${e?.message ?? e}`);
  }
  function unsettled(s) {
    if (unlist(s)) refuse(s.peer, s.id, 'unsettled', `"${s.state}" did not settle within ${settleDeadlineMs}ms`);
  }

  function pushChanges() {
    for (const name of new Set([...peers].flatMap((p) => [...p.watching.keys()]))) {
      if (reading.has(name)) continue;
      let value;
      try { value = factNamed(name).read(); } catch { continue; }
      if (typeof value?.then === 'function') {
        reading.add(name);
        value.then((v) => push(name, v)).catch(() => {}).finally(() => reading.delete(name));
      } else push(name, value);
    }
  }
  function push(name, value) {
    const json = JSON.stringify(value ?? null);
    for (const p of peers) {
      if (!p.watching.has(name) || p.watching.get(name) === json) continue;
      p.watching.set(name, json);
      p.send({ event: 'fact', fact: name, value: value ?? null, ...at() });
    }
  }

  function factNamed(name) {
    const known = facts.get(name);
    if (known || !resolveFact) return known;
    const open = resolveFact(name);
    return open ? { ...open, $type: parseType(open.type) } : undefined;
  }

  async function handle(peer, msg) {
    const { id, verb } = msg ?? {};
    if (!VERBS.includes(verb)) return refuse(peer, id, 'unknown-verb', `"${verb}" is not a protocol verb (${VERBS.join(', ')})`);
    try {
      switch (verb) {
        case 'describe':
          onDescribe?.();
          return answer(peer, id, { manifest: lab.manifest() });
        case 'enter': {
          const st = states.get(msg.state);
          if (!st) return refuse(peer, id, 'unknown-state', `no state "${msg.state}"`);
          const errors = check(st.$params, msg.params ?? {}, 'params');
          if (errors.length) return refuse(peer, id, 'bad-params', errors.join('; '));
          let until = null;
          await st.enter(msg.params ?? {}, { settled: (fn) => { until = fn; } });
          if (!until) return answer(peer, id, {});
          settling.push({ peer, id, state: msg.state, until, deadline: Date.now() + settleDeadlineMs });
          if (!frameDriven) checkSettling();
          return;
        }
        case 'fire': {
          const a = actions.get(msg.action);
          if (!a) return refuse(peer, id, 'unknown-action', `no action "${msg.action}"`);
          const errors = check(a.$params, msg.params ?? {}, 'params');
          if (errors.length) return refuse(peer, id, 'bad-params', errors.join('; '));
          let until = null;
          // An action in a frame-driven product takes frames too (a step, a door): it settles like a state.
          await a.fire(msg.params ?? {}, { settled: (fn) => { until = fn; } });
          if (!until) return answer(peer, id, {});
          settling.push({ peer, id, state: msg.action, until, deadline: Date.now() + settleDeadlineMs });
          if (!frameDriven) checkSettling();
          return;
        }
        case 'advance':
          if (!advanceFn) return refuse(peer, id, 'missing-capability', 'this product declares no `advance`');
          if (!Number.isInteger(msg.n) || msg.n < 1) return refuse(peer, id, 'bad-params', 'n: wants a positive int');
          await advanceFn(msg.n);
          return answer(peer, id, {});
        case 'reset':
          if (!resetFn) return refuse(peer, id, 'missing-capability', 'this product declares no `reset`');
          await resetFn();
          return answer(peer, id, {});
        case 'read': {
          const f = factNamed(msg.fact);
          if (!f) return refuse(peer, id, 'unknown-fact', `no fact "${msg.fact}"`);
          return answer(peer, id, { value: (await f.read()) ?? null });
        }
        case 'subscribe': {
          const f = factNamed(msg.fact);
          if (!f) return refuse(peer, id, 'unknown-fact', `no fact "${msg.fact}"`);
          peer.watching.set(msg.fact, JSON.stringify((await f.read()) ?? null));
          return answer(peer, id, {});
        }
        case 'unsubscribe':
          peer.watching.delete(msg.fact);
          return answer(peer, id, {});
      }
    } catch (e) {
      if (e instanceof Refuse) return refuse(peer, id, 'refused', e.message, e.param);
      return refuse(peer, id, 'failed', `${verb} threw: ${e?.message ?? e}`);
    }
  }

  return lab;
}
