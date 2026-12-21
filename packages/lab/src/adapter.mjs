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
 */
export function createLab({ product, frameDriven = false, frame = null, settleDeadlineMs = 5000, pollMs = 16, onDescribe = null, resolveFact = null } = {}) {
  const states = new Map();
  const actions = new Map();
  const facts = new Map();
  let resetFn = null;
  let advanceFn = null;
  const queue = [];
  const settling = [];
  const subscriptions = new Map(); // fact -> last JSON sent
  const peers = new Set();
  let pollTimer = null;

  const at = () => (frame ? { at: frame() } : {});

  const lab = {
    state(name, params, enter) { states.set(name, { params, $params: parseType({ record: params }), enter }); return lab; },
    action(name, params, fire) { actions.set(name, { params, $params: parseType({ record: params }), fire }); return lab; },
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
        states: Object.fromEntries([...states].map(([k, s]) => [k, { params: s.params }])),
        actions: Object.fromEntries([...actions].map(([k, a]) => [k, { params: a.params }])),
        facts: Object.fromEntries([...facts].map(([k, f]) => [k, { type: f.type, ...(f.push ? { push: true } : {}) }])),
        capabilities,
      };
      readManifest(raw); // a product whose registrations are not a usable manifest finds out at startup
      return raw;
    },

    /** Attach a line channel (the product's end). Answers go back on the channel the request came from. */
    serve(channel) {
      const peer = { send: (msg) => channel.send(JSON.stringify(msg)) };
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
      let done = false;
      try { done = Boolean(s.until()); } catch (e) {
        settling.splice(i, 1);
        // What the product learns only once it runs is a refusal all the same.
        if (e instanceof Refuse) refuse(s.peer, s.id, 'refused', e.message, e.param);
        else refuse(s.peer, s.id, 'failed', `settled check threw: ${e.message}`);
        continue;
      }
      if (done) { settling.splice(i, 1); answer(s.peer, s.id, {}); continue; }
      if (Date.now() > s.deadline) { settling.splice(i, 1); refuse(s.peer, s.id, 'unsettled', `"${s.state}" did not settle within ${settleDeadlineMs}ms`); }
    }
  }

  function pushChanges() {
    for (const [name, last] of subscriptions) {
      let value;
      try { value = factNamed(name).read(); } catch { continue; }
      const json = JSON.stringify(value ?? null);
      if (json === last) continue;
      subscriptions.set(name, json);
      for (const p of peers) p.send({ event: 'fact', fact: name, value: value ?? null, ...at() });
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
          subscriptions.set(msg.fact, JSON.stringify((await f.read()) ?? null));
          return answer(peer, id, {});
        }
        case 'unsubscribe':
          subscriptions.delete(msg.fact);
          return answer(peer, id, {});
      }
    } catch (e) {
      if (e instanceof Refuse) return refuse(peer, id, 'refused', e.message, e.param);
      return refuse(peer, id, 'failed', `${verb} threw: ${e?.message ?? e}`);
    }
  }

  return lab;
}
