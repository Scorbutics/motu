// The RUNNER and the JUDGE: drive a product through its flows over the protocol, and decide.
//
// The product is never asked whether something held. It reports facts; this file compares them to
// what the evidence expects. That is what keeps assertions the agent's and lets MUTATION stay generic:
// the manifest types every param, so a flow can be re-run with one param changed and must then fail —
// an assertion that still holds was asserting a constant.
//
// THREE OUTCOMES, as everywhere in motu:
//   held           — every expectation read back as declared
//   failed         — a fact contradicted the evidence, or the product refused a state it declares (exit 1)
//   could-not-run  — the wire gave out, or the flow needs a capability the product lacks (exit 2)

import { LabRefusal, LabUnreachable } from './client.mjs';
import { checkFlows, flowList } from './evidence.mjs';
import { has } from './manifest.mjs';
import { whyDown } from './health.mjs';
import { mutants } from './types.mjs';
import { judgeExpect, mutantOutcome, mutationVerdict } from './verdict.mjs';

/**
 * ONE STEP of a flow on a connected client, judged. `runLabFlows` and the lab's page both go through it, so a
 * flow watched step by step cannot hold where `lab check` fails it.
 *
 * @param {import('./client.mjs').LabClient} client
 * @param {object} step  `{ enter: { state, params } }`, or a flow's step: `{ fire, advance, expect }`
 * @returns {Promise<{ refused?: string, settleMs?: number, mismatches: Array }>}  `refused`: the product's own words
 * @throws {LabUnreachable} the wire gave out: that decides nothing
 */
export async function runLabStep(client, step, { budgetMs = 2000, timeoutMs } = {}) {
  const wait = timeoutMs === undefined ? [] : [{ timeoutMs }];
  try {
    if (step.enter) await client.enter(step.enter.state, step.enter.params ?? {}, ...wait);
    if (step.fire) await client.fire(step.fire.action, step.fire.params ?? {}, ...wait);
    if (step.advance !== undefined) await client.advance(step.advance, ...wait);
  } catch (e) {
    if (e instanceof LabRefusal) return { refused: e.message, mismatches: [] };
    throw e;
  }
  const started = Date.now();
  const readFacts = async (names) => {
    const out = {};
    for (const n of names) out[n] = await client.read(n);
    return out;
  };
  const { mismatches } = await judgeExpect({ readFacts, phases: [step.expect ?? {}], budgetMs });
  return { settleMs: Date.now() - started, mismatches };
}

/**
 * @param {object} o
 * @param {() => Promise<import('./client.mjs').LabClient>} o.open  a connected client. Called once when
 *   the product can `reset`; otherwise once PER RUN when `restartable` (each call a fresh product).
 * @param {boolean} [o.restartable]  `open()` starts a fresh product each time (a spawned process). A
 *   socket to one long-running product is not: reconnecting reaches the same, already-moved state.
 * @param {boolean} [o.fresh=restartable]  the first `open()` finds the product where the flows start, so
 *   nothing resets it before the first run. Say true for a product you put there (a snapshot restored).
 * @param {object|Array} o.flows   the evidence
 * @param {boolean} [o.mutate=true]
 * @param {boolean} [o.trace=false]  read every fact after each step (what `lab try` prints)
 * @param {number} [o.budgetMs=2000] how long an expectation may take to become true after its step
 */
export async function runLabFlows({ open, restartable = false, fresh = restartable, flows, mutate = true, trace = false, budgetMs = 2000, onFlow = null }) {
  const report = { exit: 0, manifest: null, static: [], flows: [] };
  let client;
  try {
    client = await open();
    report.manifest = client.manifest ?? (await client.describe());
  } catch (e) {
    report.exit = 2;
    report.error = `could not reach the product: ${e.message}`;
    return report;
  }
  const manifest = report.manifest;
  report.static = checkFlows(flows, manifest);
  const list = flowList(flows);
  const broken = new Set(report.static.filter((f) => f.level === 'error').map((f) => f.flow));

  // HOW EACH RUN STARTS FROM THE PRODUCT'S INITIAL STATE. A product just started is in it already; one
  // motu merely connected to may have been used, so it is reset before the first run too, when it can be.
  let first = true;
  const start = async () => {
    const why = await backToStart();
    if (why) return why;
    const down = await whyDown(manifest);
    return down && `the product is ${down}`;
  };
  const backToStart = async () => {
    const skip = first && (fresh || !has(manifest, 'reset'));
    first = false;
    if (skip) return null;
    if (has(manifest, 'reset')) { await client.reset(); return null; }
    if (restartable) {
      client.close();
      client = await open();
      if (!client.manifest) await client.describe();
      return null;
    }
    return 'every run after the first needs the product back in its initial state, and it declares no `reset` and is not restarted per run';
  };

  for (const flow of list) {
    if (broken.has(flow.name)) {
      report.flows.push({ name: flow.name, status: 'failed', error: 'the flow does not match the manifest (see the static findings)', steps: [] });
      continue;
    }
    const needsAdvance = (flow.steps ?? []).some((s) => s.advance !== undefined);
    if (needsAdvance && !has(manifest, 'advance')) {
      report.flows.push({ name: flow.name, status: 'could-not-run', error: 'it advances, and the product declares no `advance` capability', steps: [] });
      continue;
    }
    const real = await runOnce(flow, { budgetMs, trace });
    if (real.status === 'failed') {
      // It answered when the flow started. Whatever stopped it, what was read since proves nothing.
      const down = await whyDown(manifest);
      if (down) Object.assign(real, { status: 'could-not-run', error: `during the flow, the product stopped answering — ${down}` });
    }
    const result = { name: flow.name, ...real };
    if (flow.show && real.status !== 'could-not-run') result.shown = await readAll(flow.show).catch(() => undefined);
    if (mutate && real.status === 'held') result.mutation = await mutateFlow(flow, real);
    report.flows.push(result);
    onFlow?.(result);
  }

  client.close();
  const statuses = report.flows.map((f) => f.status);
  const mutationErrors = report.flows.some((f) => f.mutation?.status === 'constant');
  const mutationUnrun = report.flows.some((f) => f.mutation?.status === 'could-not-run');
  if (report.static.some((f) => f.level === 'error') || statuses.includes('failed') || mutationErrors) report.exit = 1;
  else if (statuses.includes('could-not-run') || mutationUnrun) report.exit = 2;
  else if (!report.flows.length) { report.exit = 1; report.error = 'no flows — a check that examined nothing has not passed'; }
  return report;

  async function readAll(names = Object.keys(manifest.facts)) {
    const out = {};
    for (const fact of names) {
      try { out[fact] = await client.read(fact); } catch (e) { if (e instanceof LabUnreachable) throw e; out[fact] = { error: e.message }; }
    }
    return out;
  }

  async function runOnce(flow, { budgetMs: budget, trace: tracing, params = null, steps = null }) {
    const runSteps = steps ?? flow.steps ?? [];
    const out = { status: 'held', steps: [] };
    try {
      const why = await start();
      if (why) return { status: 'could-not-run', error: why, steps: [], started: false };
      const enterParams = params ?? flow.enter.params ?? {};
      const entered = await runLabStep(client, { enter: { state: flow.enter.state, params: enterParams } });
      if (entered.refused !== undefined) return { status: 'failed', refused: true, error: `the product refused to enter "${flow.enter.state}" ${JSON.stringify(enterParams)}: ${entered.refused}`, steps: [] };
      if (tracing) out.entered = await readAll();
      for (const [i, step] of runSteps.entries()) {
        const record = { step: i + 1 };
        const { refused, settleMs, mismatches } = await runLabStep(client, step, { budgetMs: budget });
        if (refused !== undefined) {
          out.status = 'failed';
          out.refused = true;
          record.error = `the product refused: ${refused}`;
          out.steps.push(record);
          return out;
        }
        record.settleMs = settleMs;
        record.mismatches = mismatches;
        if (tracing) record.facts = await readAll();
        out.steps.push(record);
        if (mismatches.length) { out.status = 'failed'; return out; }
      }
      return out;
    } catch (e) {
      if (e instanceof LabUnreachable) return { status: 'could-not-run', error: e.message, steps: out.steps };
      return { status: 'failed', error: `the runner met: ${e.message}`, steps: out.steps };
    }
  }

  // One mutant per leaf of the enter params and of each step's fire params. The question per leaf:
  // does ANY assertion depend on it? Judged by the shared rules (verdict.mjs): a mutant that BROKE the
  // product — refused, errored — proves nothing, and a JSON leaf's typed mutant decides when its crude
  // one broke.
  async function mutateFlow(flow, real) {
    const state = manifest.states[flow.enter.state];
    const plan = [];
    for (const m of mutants(state.$params, flow.enter.params ?? {})) plan.push({ label: `enter.${m.label}`, of: m.of && `enter.${m.of}`, added: m.added, params: m.value });
    (flow.steps ?? []).forEach((step, i) => {
      if (!step.fire) return;
      const action = manifest.actions[step.fire.action];
      for (const m of mutants(action.$params, step.fire.params ?? {})) {
        const steps = flow.steps.map((s, j) => (j === i ? { ...s, fire: { ...s.fire, params: m.value } } : s));
        const at = `step ${i + 1}.${step.fire.action}.`;
        plan.push({ label: `${at}${m.label}`, of: m.of && `${at}${m.of}`, added: m.added, steps });
      }
    });
    if (!plan.length) return { status: 'nothing-to-mutate', killed: [], survived: [], unproven: [] };
    // A mutant is EXPECTED to fail, so it gets what the real run needed to hold, with margin — not the
    // full budget per failure (the web lagoon learned this: waiting 2s for each mutant to fail was
    // most of what mutation cost).
    const realSettle = Math.max(0, ...real.steps.map((s) => s.settleMs ?? 0));
    const mutantBudget = Math.min(budgetMs, Math.max(300, 3 * realSettle + 250));
    const killed = [];
    const survived = [];
    const unproven = [];
    const outcomes = new Map();
    for (const m of plan) {
      // A typed mutant is consulted only when its crude one broke the product.
      if (m.of && outcomes.get(m.of)?.kind !== 'broke') continue;
      const run = await runOnce(flow, { budgetMs: mutantBudget, trace: false, params: m.params, steps: m.steps });
      if (run.status === 'could-not-run') return { status: 'could-not-run', error: run.error, killed, survived, unproven };
      const mismatches = run.steps.reduce((n, s) => n + (s.mismatches?.length ?? 0), 0);
      outcomes.set(m.label, mutantOutcome({ held: run.status === 'held', error: run.error ?? run.steps.find((s) => s.error)?.error ?? null, mismatches }));
    }
    for (const m of plan) {
      if (m.of) continue;
      const typed = plan.find((t) => t.of === m.label);
      const v = mutationVerdict(outcomes.get(m.label), typed ? outcomes.get(typed.label) ?? null : null);
      if (v.verdict === 'killed') killed.push(m.label);
      else if (v.verdict === 'constant') survived.push(v.via === 'typed' ? `${m.label} (as another value of its type)` : m.label);
      else unproven.push({ label: m.label, why: v.why, ...(m.added ? { added: true } : {}) });
    }
    // EVERY mutant survived: no assertion depends on anything the flow chose — it asserts a constant.
    // Some survived: those params are declared and nothing checks them — either the evidence does not
    // look, or the product ignores the param its manifest claims (the declaration is the product's to fix).
    const status = !killed.length && survived.length ? 'constant' : survived.length ? 'partial' : killed.length ? 'held' : 'unproven';
    return { status, killed, survived, unproven };
  }
}

/**
 * The same, several flows at a time: `jobs` products side by side, each taking the next flow when it is done with one.
 * For products that are started (`restartable`): two flows on one would move each other's state.
 */
export async function runLabFlowsBeside({ jobs = 1, open, flows, onFlow = null, ...rest }) {
  const list = flowList(flows);
  if (jobs <= 1 || list.length <= 1) return runLabFlows({ open, restartable: true, flows, onFlow, ...rest });
  const reports = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, list.length) }, async () => {
    let client = null, used = false;
    const drop = () => { client?.close(); client = null; used = false; };
    while (next < list.length) {
      const i = next++;
      const report = reports[i] = await runLabFlows({
        ...rest, onFlow, flows: [list[i]], restartable: true, fresh: !used,
        // Kept from one flow to the next: starting a product may be most of what a flow costs.
        open: async () => {
          if (used && (!client || client.closed || !has(client.manifest, 'reset'))) drop();
          if (!client) { client = await open(); await client.describe(); }
          used = true;
          return new Proxy(client, { get: (c, k) => (k === 'close' ? () => {} : typeof c[k] === 'function' ? c[k].bind(c) : c[k]) });
        },
      });
      if (report.exit === 2) drop(); // whatever stopped it is not the next flow's to meet
    }
    drop();
  }));
  const exits = reports.map((r) => r.exit);
  return {
    exit: exits.includes(1) ? 1 : exits.includes(2) ? 2 : 0, manifest: reports.find((r) => r.manifest)?.manifest ?? null,
    static: reports.flatMap((r) => r.static), flows: reports.flatMap((r, i) => (r.flows.length ? r.flows : [{ name: list[i].name, status: 'could-not-run', error: r.error, steps: [] }])),
  };
}

/** A report as lines a person reads. */
export function formatReport(report) {
  const lines = [];
  if (report.error) lines.push(`✗ ${report.error}`);
  for (const f of report.static) lines.push(`${f.level === 'error' ? '✗' : '!'} ${f.flow}${f.step ? ` · step ${f.step}` : ''}: ${f.message}`);
  for (const f of report.flows) {
    const mark = f.status === 'held' ? '✓' : f.status === 'failed' ? '✗' : '?';
    lines.push(`${mark} ${f.name}${f.status === 'could-not-run' ? ' — could not run' : ''}`);
    if (f.error) lines.push(`    ${f.error}`);
    for (const s of f.steps ?? []) {
      if (s.error) lines.push(`    step ${s.step}: ${s.error}`);
      for (const m of s.mismatches ?? []) lines.push(`    step ${s.step}: ${m.fact} is ${JSON.stringify(m.actual)}, expected ${JSON.stringify(m.expected)}`);
    }
    for (const [fact, value] of Object.entries(f.shown ?? {})) lines.push(`    ${fact} = ${JSON.stringify(value)}`);
    const mu = f.mutation;
    if (mu) {
      if (mu.status === 'constant') lines.push(`  ✗ mutation: no assertion depends on any param (${mu.survived.join(', ')}) — it asserts a constant`);
      else if (mu.status === 'partial') lines.push(`  ! mutation: nothing checks ${mu.survived.join(', ')} — the evidence does not look, or the product ignores it`);
      else if (mu.status === 'could-not-run') lines.push(`  ? mutation could not run: ${mu.error}`);
      else if (mu.status === 'held') lines.push(`  ✓ mutation: ${mu.killed.length} mutant(s) killed`);
      else if (mu.status === 'unproven') lines.push(`  ! mutation: every mutant broke the product — this flow's discrimination is unproven`);
      const added = (mu.unproven ?? []).filter((u) => u.added);
      const broke = (mu.unproven ?? []).filter((u) => !u.added);
      if (broke.length) lines.push(`    broke the product (proves nothing either way): ${broke.map((u) => `${u.label} — ${u.why}`).join('; ')}`);
      if (added.length) lines.push(`    ${added.length} optional param(s) left out, given a value: refused, as a filter would be (--json lists them)`);
    }
  }
  const verdict = report.exit === 0 ? 'PASS' : report.exit === 1 ? 'FAIL' : 'INCONCLUSIVE';
  lines.push(`${verdict} (exit ${report.exit})`);
  return lines.join('\n');
}
