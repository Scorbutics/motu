// A BACKEND's lab: the generic half of what every backend can be made to do.
//
// A backend has no screen and no loop, but it has the same two things a game has: a STATE (its rows, its
// queue) and a FRAME (one queued request delivered). What it adds is an OUTSIDE that can go wrong. So:
//
//   state    entering one opens an ENVIRONMENT the product builds (its real schema, its stand-ins)
//   frame    one delivery — `advance(n)`, or `deliver {copies}` for the duplicate a queue may always send
//   knobs    `fail {call, outcome, times}`: what a third party does next
//   facts    the queue, what the operations touched, and whatever the product declares
//
// THE KNOBS ARE READ FROM ASSAY, never listed here. `.assay/operations.json` already declares every
// third-party call an operation may make, and a gate already keeps it true; that list IS the list of
// things that can go wrong. A call added to an operation becomes a knob, and a line in the sweep below,
// with nobody remembering to.
//
// motu does not depend on assay: the product passes its seam (`import * as seam from
// '@scorbutics/assay-seam'`) and its declaration in. Nor does it repeat assay's gate. The lab writes the
// ledger of everything it caused as an assay CORPUS, and `assay check <corpus>` judges the boundary —
// on the failure paths, which probes rarely reach.

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createLab, Refuse } from './adapter.mjs';

/**
 * How a call goes wrong. `unreachable`: it never arrived, nothing happened there. `reply-lost`: it
 * arrived and took effect, and we never heard back — the one that duplicates things. Else a status.
 */
export const OUTCOMES = ['unreachable', 'reply-lost', '404', '429', '500', '503'];

/**
 * Opt-in, for an environment that can do it: the process dies while it waits for this call's answer. No
 * `catch`, no `finally`, and its open transactions are rolled back: what a redeploy does to a run.
 */
export const KILLED = 'killed';

/** Far above any legitimate chain; reaching it means the operations feed themselves. */
const MAX_DELIVERIES = 200;

const WRITES = new Set(['insert', 'update', 'upsert', 'delete']);

/** The third-party calls the named operations declare (all operations when none is named), sorted. */
export function declaredCalls(declaration, operations = Object.keys(declaration.operations)) {
  const calls = new Set();
  for (const name of operations) {
    const op = declaration.operations[name];
    if (!op) throw new Error(`the assay declaration has no operation "${name}"`);
    for (const call of op.calls ?? []) calls.add(call);
  }
  return [...calls].sort();
}

/** A declared call (`GET host/orders/{id}`) as a RegExp on the real one (`GET host/orders/42`). */
export function callPattern(call) {
  const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${call.split(/\{\w+\}/).map(literal).join('[^/]+')}$`);
}

/**
 * @param {object} o
 * @param {string} o.product
 * @param {object} o.declaration     `.assay/operations.json`, parsed
 * @param {string[]} [o.operations]  the operations this lab is about: their calls are its knobs
 * @param {string[]} [o.jobs]        scheduled jobs `tick` may run
 * @param {boolean} [o.clock]        the environments can move time (`elapse`)
 * @param {string[]} [o.outcomes]    `OUTCOMES`, plus any the environments add (`KILLED`)
 * @param {boolean} [o.after]        `fail` takes `after`: how many matching calls go through first
 * @param {boolean} [o.holds]        the environments can keep a call waiting: `hold`, `release`, `held`
 * @param {boolean} [o.served]      the product is up for a person to use: its operations start by themselves, so
 *   nothing is queued or delivered. The environments have `busy()` and `received()` instead of `queued` / `deliver`
 * @param {number} [o.settleDeadlineMs=30000]  how long a handler's `settled` may take
 * @param {object} [o.world]         what is real here: `{ Payments: { is: 'mocked', calls: ['POST …'] } }`. Every
 *   declared call must be under one, so the list cannot leave one out
 * @param {object|Function} [o.endpoints]  the product's own addresses, when it is served: see createLab
 * @param {object} [o.seam]          `@scorbutics/assay-seam`; without it there are no `effects.*` facts
 * @param {object} [o.rpcWrites]     `.assay/rpc-writes.json`'s `writes`: what each database function writes
 * @param {string} [o.corpus]        file to write the ledger to, for `assay check`
 */
export function createBackendLab({ product, declaration, operations, jobs = [], clock = false, outcomes = OUTCOMES, after = false, holds = false, served = false, world = null, endpoints = null, seam = null, rpcWrites = {}, corpus = null, settleDeadlineMs = 30000 }) {
  const calls = declaredCalls(declaration, operations);
  if (corpus && !seam) throw new Error('a corpus is the seam\'s ledger: pass `seam` too');
  if (world) {
    const covered = new Set(Object.values(world).flatMap((w) => w.calls ?? []));
    const silent = calls.filter((c) => !covered.has(c));
    const unknown = [...covered].filter((c) => !calls.includes(c));
    if (silent.length) throw new Error(`world: nothing says what answers ${silent.join(', ')}`);
    if (unknown.length) throw new Error(`world: ${unknown.join(', ')} is not a declared call`);
  }
  let env = null;
  let deliveries = 0;
  let entries = [];
  // With `holds`, a delivery may stop on a held call, so it is started and watched, never awaited.
  let running = new Set();
  let broken = [];
  let gated = false;

  const lab = createLab({ product, frame: () => deliveries, settleDeadlineMs, world, endpoints });

  if (corpus) { mkdirSync(dirname(corpus), { recursive: true }); writeFileSync(corpus, ''); }
  if (seam) {
    seam.setLedgerSink((entry) => {
      entries.push(entry);
      if (corpus) appendFileSync(corpus, `${seam.LEDGER_TAG} ${JSON.stringify(entry)}\n`);
    });
  }

  async function close() {
    const last = env;
    env = null;
    deliveries = 0;
    entries = [];
    running = new Set();
    broken = [];
    gated = false;
    await last?.close();
  }
  const inside = () => {
    if (!env) throw new Refuse('enter a state first: there is no environment yet');
    return env;
  };
  // An operation may swallow the error of a call nothing answers, and carry on. Silence there would let a
  // flow hold over a call its author never knew about.
  function allAnswered() {
    // Served, it is in `calls.received`: a step cannot fail for what a click did before it.
    const missing = served ? [] : env?.undeclared?.() ?? [];
    if (missing.length) throw new Error(`nothing in this environment answers ${[...new Set(missing)].join(', ')}`);
  }
  async function deliver(copies) {
    if (!holds) await inside().deliver({ copies });
    else {
      const mine = running; // a delivery of an environment closed since reports to nobody
      const errors = broken;
      const run = Promise.resolve(inside().deliver({ copies })).catch((e) => errors.push(e)).finally(() => mine.delete(run));
      mine.add(run);
    }
    deliveries += copies;
    if (holds) await quiet();
  }
  /** Until everything started is over, or waits on a held call. */
  async function quiet() {
    const e = inside();
    const busy = () => (e.busy ? e.busy() : running.size > e.held().length);
    do await new Promise((r) => setTimeout(r, 1)); while (e === env && (served || running.size) && busy());
    if (broken.length) throw broken.shift();
  }
  async function settle(copies) {
    for (let n = 0; (await inside().queued()).length; n++) {
      if (n === MAX_DELIVERIES) throw new Error(`still not settled after ${MAX_DELIVERIES} deliveries`);
      await deliver(copies);
    }
  }
  /** A handler's `settled`, whose condition also fails on a call nothing answers. */
  const watched = ({ settled }) => ({
    settled: (until) => settled(async () => { const done = await until(); if (done) allAnswered(); return done; }),
  });
  const positive = (n, param) => { if (n < 1) throw new Refuse(`${param} wants at least 1`, param); };

  const backend = {
    /** `open(params, { settled })` returns the environment: see BackendEnvironment. The previous one is closed first. */
    state(name, params, open, about) {
      lab.state(name, params, async (p, ctx) => { await close(); env = await open(p, watched(ctx)); allAnswered(); }, about);
      return backend;
    },
    /** `fire(params, env, { settled })`: `settled(fn)` delays the answer until `fn` holds. */
    action(name, params, fire, about) {
      const unknown = (about?.calls ?? []).filter((c) => !calls.includes(c));
      if (unknown.length) throw new Error(`${name}: ${unknown.join(', ')} is not a declared call`);
      lab.action(name, params, async (p, ctx) => { await fire(p, inside(), watched(ctx)); allAnswered(); }, about);
      return backend;
    },
    /** `read(env)`. Null before any state is entered, so declare the type optional. */
    fact(name, type, read) {
      lab.fact(name, type, () => (env ? read(env) : null));
      return backend;
    },
    /** The protocol end, for `listen(lab)` or `lab.serve(channel)`. */
    lab,
    close,
  };

  if (calls.length) {
    const notNegative = (n, param) => { if (n < 0) throw new Refuse(`${param} wants at least 0`, param); };
    backend.action('fail', { call: calls, outcome: outcomes, times: 'int', ...(after ? { after: 'int?' } : {}) }, ({ call, outcome, times, after: skipped }, e) => {
      positive(times, 'times');
      notNegative(skipped ?? 0, 'after');
      return e.fail(callPattern(call), /^\d+$/.test(outcome) ? { status: Number(outcome) } : outcome, times, ...(after ? [skipped ?? 0] : []));
    }, { note: "The call's next answers are this failure instead of the real one" });
    if (holds) {
      backend.action('hold', { call: calls, after: 'int?' }, async ({ call, after: skipped }, e) => {
        notNegative(skipped ?? 0, 'after');
        await e.hold(callPattern(call), skipped ?? 0);
        gated = true;
      }, { note: "The call's next request waits, unanswered, until released" });
      backend.action('release', { times: 'int?' }, async ({ times }, e) => {
        if (times != null) positive(times, 'times');
        const waiting = e.held().length;
        if (times != null ? waiting < times : !gated && !waiting) throw new Refuse(waiting ? `only ${waiting} call(s) are held` : 'nothing is held', times != null ? 'times' : undefined);
        await e.release(times ?? null);
        if (times == null) gated = false;
        await quiet();
      }, { note: 'Answer the calls held back: all of them, or this many' });
      backend.fact('held', { optional: { list: 'string' } }, (e) => [...e.held()]);
    }
    backend.fact('faults.unmet', { optional: { list: 'string' } }, (e) => e.unmetFaults());
  }
  if (served) {
    backend.action('settle', {}, (_p, e, { settled }) => settled(() => !e.busy()), { note: "Wait until the product's own work is over" });
    backend.fact('calls.received', { optional: { list: { record: { call: 'string', answer: 'string' } } } }, (e) => [...e.received()]);
  } else queue();
  if (jobs.length) backend.action('tick', { job: jobs }, ({ job }, e) => e.tick(job), { note: 'Run a scheduled job now' });
  if (clock) backend.action('elapse', { minutes: 'int' }, ({ minutes }, e) => { positive(minutes, 'minutes'); return e.elapse(minutes); }, { note: "Move the product's clock forward" });
  lab.reset(close);

  /** The operations waiting to be delivered, and the ways to deliver them. */
  function queue() {
    backend.action('settle', {}, () => settle(1), { note: 'Deliver what is queued, until nothing is' });
    // Its own action, not an option of `settle`: at-least-once delivery is a promise worth a flow of its own.
    backend.action('settle-duplicated', { copies: 'int' }, ({ copies }) => { positive(copies, 'copies'); return settle(copies); }, { note: 'The same, each request delivered several times' });
    backend.action('deliver', { copies: 'int' }, async ({ copies }) => {
      positive(copies, 'copies');
      if (!(await inside().queued()).length) throw new Refuse('nothing is queued');
      await deliver(copies);
    }, { note: 'Deliver the first queued request, once or more' });
    lab.advance(async (n) => {
      const waiting = (await inside().queued()).length;
      if (!waiting) throw new Refuse('nothing is queued');
      for (let i = 0; i < n; i++) {
        if (!(await inside().queued()).length) throw new Refuse(`only ${i} request(s) were queued`);
        await deliver(1);
      }
      allAnswered();
    });
    backend.fact('queue', { optional: { list: 'string' } }, async (e) => (await e.queued()).map((q) => q.operation));
    backend.fact('deliveries', 'int?', () => deliveries);
  }
  if (seam) {
    const distinct = (list) => [...new Set(list)].sort();
    // A failed statement wrote nothing; a function counts as what it writes.
    backend.fact('effects.writes', { optional: { list: 'string' } }, () => distinct(entries.filter((e) => !e.error).flatMap((e) =>
      (WRITES.has(e.verb) ? [e.target] : e.verb === 'rpc' ? rpcWrites[e.target] ?? [] : []))));
    backend.fact('effects.calls', { optional: { list: 'string' } }, () => distinct(entries.filter((e) => e.verb === 'call').map((e) => e.target)));
  }
  return backend;
}

/**
 * ONE FLOW PER DECLARED CALL AND OUTCOME: break exactly that, run the same steps, expect the same end.
 *
 * What makes it worth more than the flows one thinks of: the calls come from assay's declaration, so it
 * asks about the ones nobody thought of. Run it with `--no-mutate` — the sweep already varies the input,
 * and each flow expects `faults.unmet: []`, so a call the scenario never makes fails instead of holding.
 *
 * @param {object} o
 * @param {string[]} o.calls     `declaredCalls(declaration, ['process-payment'])`
 * @param {string[]} [o.outcomes]
 * @param {number[]|Record<string, number[]>} [o.after=[0]]  which of a call's matches to break, by how many go
 *   through first: `[0, 4]` for the first and the fifth. Per call, those not named get `[0]`. The lab must
 *   declare `after`.
 * @param {object} o.enter       the state each flow starts from
 * @param {object[]} o.steps     from the fault to the recovered end
 * @param {object} o.expect      what must be true at the end, WHATEVER failed on the way
 * @param {Record<string,string>} [o.skip]  call -> why this scenario never makes it
 * @param {Record<string,{why: string, expect: object}>} [o.known]  `call · outcome` -> a defect known and
 *   not fixed yet, pinned to what really happens: fixing it breaks the flow, and the entry goes.
 */
export function faultSweep({ calls, outcomes = ['unreachable', 'reply-lost', '503'], after = [0], enter, steps, expect, skip = {}, known = {} }) {
  if (!steps?.length) throw new Error('faultSweep: `steps` must drive the scenario to its end');
  const flows = {};
  for (const call of calls) {
    if (call in skip) continue;
    for (const outcome of outcomes) {
      // A read has no effect to lose: its lost reply is `unreachable`.
      if (outcome === 'reply-lost' && /^(GET|HEAD) /.test(call) && outcomes.includes('unreachable')) continue;
      for (const skipped of (Array.isArray(after) ? after : after[call] ?? [0])) {
        const name = `${call} · ${outcome}${skipped ? ` · after ${skipped}` : ''}`;
        const end = { ...expect, ...known[name]?.expect, 'faults.unmet': [] };
        const last = steps[steps.length - 1];
        flows[name] = {
          enter,
          steps: [
            { fire: { action: 'fail', params: { call, outcome, times: 1, ...(skipped ? { after: skipped } : {}) } } },
            ...steps.slice(0, -1),
            { ...last, expect: { ...last.expect, ...end } },
          ],
        };
      }
    }
  }
  // A stale entry is a claim about nothing.
  const stale = [
    ...Object.keys(skip).filter((c) => !calls.includes(c)).map((c) => `skip: "${c}" is not a declared call`),
    ...(Array.isArray(after) ? [] : Object.keys(after)).filter((c) => !calls.includes(c)).map((c) => `after: "${c}" is not a declared call`),
    ...Object.keys(known).filter((k) => !(k in flows)).map((k) => `known: "${k}" is not in the sweep`),
  ];
  if (stale.length) throw new Error(`faultSweep:\n  - ${stale.join('\n  - ')}`);
  return flows;
}
