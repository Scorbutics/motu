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
import { mutants } from './types.mjs';

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} o
 * @param {() => Promise<import('./client.mjs').LabClient>} o.open  a connected client. Called once when
 *   the product can `reset`; otherwise once PER RUN when `restartable` (each call a fresh product).
 * @param {boolean} [o.restartable]  `open()` starts a fresh product each time (a spawned process). A
 *   socket to one long-running product is not: reconnecting reaches the same, already-moved state.
 * @param {object|Array} o.flows   the evidence
 * @param {boolean} [o.mutate=true]
 * @param {boolean} [o.trace=false]  read every fact after each step (what `lab try` prints)
 * @param {number} [o.budgetMs=2000] how long an expectation may take to become true after its step
 */
export async function runLabFlows({ open, restartable = false, flows, mutate = true, trace = false, budgetMs = 2000, onFlow = null }) {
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

  // HOW EACH RUN STARTS FROM THE PRODUCT'S INITIAL STATE. The first run of a session already does.
  let fresh = true;
  const start = async () => {
    if (fresh) { fresh = false; return null; }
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
    const result = { name: flow.name, ...real };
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

  async function readAll() {
    const out = {};
    for (const fact of Object.keys(manifest.facts)) {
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
      try {
        await client.enter(flow.enter.state, enterParams);
      } catch (e) {
        if (e instanceof LabRefusal) return { status: 'failed', refused: true, error: `the product refused to enter "${flow.enter.state}" ${JSON.stringify(enterParams)}: ${e.message}`, steps: [] };
        throw e;
      }
      if (tracing) out.entered = await readAll();
      for (const [i, step] of runSteps.entries()) {
        const record = { step: i + 1 };
        try {
          if (step.fire) await client.fire(step.fire.action, step.fire.params ?? {});
          if (step.advance !== undefined) await client.advance(step.advance);
        } catch (e) {
          if (e instanceof LabRefusal) {
            out.status = 'failed';
            out.refused = true;
            record.error = `the product refused: ${e.message}`;
            out.steps.push(record);
            return out;
          }
          throw e;
        }
        const expect = step.expect ?? {};
        const started = Date.now();
        let mismatches = [];
        for (;;) {
          mismatches = [];
          for (const [fact, expected] of Object.entries(expect)) {
            const actual = await client.read(fact);
            if (!same(expected, actual)) mismatches.push({ fact, expected, actual });
          }
          if (!mismatches.length || Date.now() - started >= budget) break;
          await sleep(40);
        }
        record.settleMs = Date.now() - started;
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
  // does ANY assertion depend on it?
  async function mutateFlow(flow, real) {
    const state = manifest.states[flow.enter.state];
    const plan = [];
    for (const m of mutants(state.$params, flow.enter.params ?? {})) plan.push({ label: `enter.${m.label}`, params: m.value });
    (flow.steps ?? []).forEach((step, i) => {
      if (!step.fire) return;
      const action = manifest.actions[step.fire.action];
      for (const m of mutants(action.$params, step.fire.params ?? {})) {
        const steps = flow.steps.map((s, j) => (j === i ? { ...s, fire: { ...s.fire, params: m.value } } : s));
        plan.push({ label: `step ${i + 1}.${step.fire.action}.${m.label}`, steps });
      }
    });
    if (!plan.length) return { status: 'nothing-to-mutate', killed: [], survived: [], refused: [] };
    // A mutant is EXPECTED to fail, so it gets what the real run needed to hold, with margin — not the
    // full budget per failure (the web lagoon learned this: waiting 2s for each mutant to fail was
    // most of what mutation cost).
    const realSettle = Math.max(0, ...real.steps.map((s) => s.settleMs ?? 0));
    const mutantBudget = Math.min(budgetMs, Math.max(300, 3 * realSettle + 250));
    const killed = [];
    const survived = [];
    const refused = [];
    for (const m of plan) {
      const run = await runOnce(flow, { budgetMs: mutantBudget, trace: false, params: m.params, steps: m.steps });
      if (run.status === 'could-not-run') return { status: 'could-not-run', error: run.error, killed, survived, refused };
      if (run.refused) refused.push(m.label);
      else if (run.status === 'failed') killed.push(m.label);
      else survived.push(m.label);
    }
    // EVERY mutant survived: no assertion depends on anything the flow chose — it asserts a constant.
    // Some survived: those params are declared and nothing checks them — either the evidence does not
    // look, or the product ignores the param its manifest claims (the declaration is the product's to fix).
    const status = !killed.length && survived.length ? 'constant' : survived.length ? 'partial' : 'held';
    return { status, killed, survived, refused };
  }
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
    const mu = f.mutation;
    if (mu) {
      if (mu.status === 'constant') lines.push(`  ✗ mutation: no assertion depends on any param (${mu.survived.join(', ')}) — it asserts a constant`);
      else if (mu.status === 'partial') lines.push(`  ! mutation: nothing checks ${mu.survived.join(', ')} — the evidence does not look, or the product ignores it`);
      else if (mu.status === 'could-not-run') lines.push(`  ? mutation could not run: ${mu.error}`);
      else if (mu.status === 'held') lines.push(`  ✓ mutation: ${mu.killed.length} mutant(s) killed`);
      if (mu.refused?.length) lines.push(`    refused by the product (proves nothing either way): ${mu.refused.join(', ')}`);
    }
  }
  const verdict = report.exit === 0 ? 'PASS' : report.exit === 1 ? 'FAIL' : 'INCONCLUSIVE';
  lines.push(`${verdict} (exit ${report.exit})`);
  return lines.join('\n');
}
