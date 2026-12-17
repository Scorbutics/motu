// A REGION'S FLOWS, DRIVEN OVER THE LAB PROTOCOL — the web lagoon as the protocol's first adapter.
//
// This is `runRegionFlows`' body with one change of seam: everything it did to the page through ad-hoc
// `page.evaluate` calls now goes through `@motujs/lab`'s client to the page's `window.__motuLab`
// (packages/react/src/lagoon-lab.ts). ENTER a region state, FIRE a step's stimulus, READ facts. What a
// step must hold, for how long, and what counts as a failure stays HERE — the judge is motu's, the
// page only reports.
//
// MOVED, NOT REWRITTEN: every wait, budget, ledger and message is the one `runRegionFlows` had, and
// the gate for this move is that every region's verdicts are identical before and after it. The
// reasons behind each rule are recorded where the in-page half now lives, and in git history.
//
// One thing stays outside the protocol, deliberately: the CHART (`window.__motuLagoonChart`). It is
// not a flow and not a fact — it replays the region's evidence to place its what-ifs — so it remains
// a direct call, made last, as before.

import { LabClient, LabRefusal, LabUnreachable } from '@motujs/lab';
import { setTimeout as sleep } from 'node:timers/promises';
import { expectCallsMismatches } from './lib/expect-calls.mjs';
import { ENVIRONMENTAL } from './commands/verify/report.mjs';

/**
 * A line channel onto the page's `window.__motuLab`: each request is one `page.evaluate` resolving
 * with its answer line. A call whose page went away REJECTS, and the channel closes — the client then
 * reads every pending and later request as an unreachable wire, never as an answer.
 */
export function pageChannel(page) {
  const lines = [];
  const closes = [];
  let closed = false;
  const close = (why) => {
    if (closed) return;
    closed = true;
    for (const cb of closes) cb(why);
  };
  return {
    send(line) {
      if (closed) throw new Error('channel closed');
      page
        .evaluate((l) => window.__motuLab.call(l), line)
        .then((answer) => { for (const cb of lines) cb(answer); })
        .catch((err) => close(`the lagoon page stopped answering: ${String(err?.message ?? err).split('\n')[0]}`));
    },
    onLine(cb) { lines.push(cb); },
    onClose(cb) { closes.push(cb); },
    close() { close('closed by motu'); },
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** CASE-INSENSITIVE: `innerText` reports what `text-transform` produced (see the runner's history). */
const contains = (haystack, needle) => haystack.toLowerCase().includes(String(needle).toLowerCase());

/** Poll `check` every 50ms within `budgetMs`, then answer it once more — exactly the in-page `settled`. */
async function settled(check, budgetMs) {
  const until = Date.now() + budgetMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= until) return check();
    await sleep(50);
  }
}

/**
 * Drive `scenarios` against the region `id` already mounted on `page` (mountpoints view).
 * Returns what `runRegionFlows` returns.
 */
export async function driveRegionFlows(page, { id, scenarios = [], chartWith = null, trace = false, onStep = null, diagnostics = [] }) {
  await page.waitForFunction(() => !!window.__motuLagoon && !!window.__motuLab, null, { timeout: 15000 }).catch(() => {});
  await sleep(400);
  // Long enough for an `enter` that re-composes a dock, switches a world and remounts (each up to 10s).
  const client = new LabClient(pageChannel(page), { timeoutMs: 120000 });
  // A wire that gave out is the LANE's failure — rethrown, so the caller says "could not run".
  const lane = (e) => { if (e instanceof LabUnreachable) throw e; };
  const quiet = (p) => p.catch((e) => { lane(e); return undefined; });
  const read = (fact) => client.read(fact);

  // WHAT MOVED WHILE THE REGION MERELY RENDERED: reset the tally, remount, read — before any emit.
  await quiet(client.fire('outputs.reset'));
  await quiet(client.fire('remount'));
  await sleep(600);
  const renderOutputs = (await quiet(read('outputs'))) ?? [];

  const out = [];
  const lastSeq = async () => Math.max(0, ...(((await quiet(read('calls'))) ?? []).map((c) => c.seq)));
  const callsSince = async (seq) => ((await quiet(read('calls'))) ?? []).filter((c) => c.seq > seq);
  const timings = [];
  const laneStarted = Date.now();
  const killed = new Set();
  const suspects = [];
  const suspectSeen = new Set();
  const isMutantScenario = (sc) => Boolean(sc.__nullIsland || sc.__killGroup || sc.__world || /^µ /.test(String(sc.name ?? '')));
  const settledIn = new Map();
  const budgetFor = (of, index) => {
    const real = settledIn.get(`${of}#${index}`);
    return real == null ? 2000 : Math.min(2000, Math.max(400, 3 * real + 250));
  };

  for (const scenario of scenarios) {
    if (scenario.__killGroup && killed.has(scenario.__killGroup)) continue;
    const scenarioStarted = Date.now();
    const name = scenario.name ?? 'flow';
    // ENTER: the composition, the world, a null island, a fresh store with the region's seed, the
    // flow's seed, and a mount in that state — one verb, answered once the region has mounted.
    try {
      await client.enter('region', {
        id,
        ...(scenario.seed ? { seed: scenario.seed } : {}),
        ...(scenario.world ? { world: scenario.world } : {}),
        ...(scenario.dock ? { dock: scenario.dock } : {}),
        ...(scenario.__nullIsland ? { nullIsland: { slot: scenario.__nullIsland.slot, mode: scenario.__nullIsland.mode ?? null } } : {}),
      });
    } catch (e) {
      lane(e);
      const refused = e instanceof LabRefusal ? e : null;
      out.push({
        scenario: name, step: 1, ok: false,
        ...(refused?.param === 'nullIsland' ? { unsupported: true } : {}),
        error: refused ? e.message.replace(/^enter: /, '') : `could not enter the region: ${e.message}`,
        mismatches: [], calls: 0, undeclared: [],
      });
      continue;
    }
    let mark = (await quiet(read('calls.mount-mark'))) ?? (await lastSeq());

    for (let [index, step] of (scenario.steps ?? []).entries()) {
      step = index === 0 ? { ...step, __seedNow: true } : step;
      if (trace) step = { ...step, __trace: true };
      if (scenario.__nullIsland && scenario.__of) step = { ...step, __budgetMs: budgetFor(scenario.__of, index) };
      const crashes = [];
      const onCrash = (err) => crashes.push(String(err?.message || err).split('\n')[0].slice(0, 200));
      page.on('pageerror', onCrash);

      const result = await runStep(step, scenario.seed ?? {});
      await sleep(150);
      page.off('pageerror', onCrash);
      const landed = await callsSince(mark);
      if (!isMutantScenario(scenario) && !step.__mutant) {
        for (const sus of (await quiet(read('suspects'))) ?? []) {
          const key = JSON.stringify(sus);
          if (!suspectSeen.has(key)) {
            suspectSeen.add(key);
            suspects.push(sus);
          }
        }
      }
      mark = landed.reduce((m, c) => Math.max(m, c.seq), mark);
      const callMismatches = result.error ? [] : expectCallsMismatches(step.expectCalls, landed);
      const traced = !trace ? null : { keys: (await quiet(read('keys'))) ?? {} };
      if (onStep) await onStep(page, { scenario: name, step: index + 1 }).catch(() => {});
      out.push({
        ...(traced ? { trace: { keys: traced.keys, surface: result.surface ?? {}, calls: landed.map((c) => `${c.method} ${c.label || c.url} ${c.status}`) } } : {}),
        scenario: name,
        step: index + 1,
        ok: !result.error && result.mismatches.length === 0 && callMismatches.length === 0 && result.alive !== false,
        error: result.error ?? (result.alive === false ? 'the region rendered nothing after this step' : null),
        mismatches: [...(result.mismatches ?? []), ...callMismatches],
        crashed: crashes[0] ?? null,
        calls: landed.length,
        undeclared: landed.filter((c) => !c.ok && !c.declared),
      });
      if (!scenario.__nullIsland && !scenario.__killGroup && !step.__mutant && result.settleMs != null) {
        settledIn.set(`${name}#${index}`, result.settleMs);
      }
      if (result.threw) break;
      if (scenario.__killGroup && !out[out.length - 1].ok) {
        killed.add(scenario.__killGroup);
        break;
      }
    }
    timings.push({ scenario: name, ms: Date.now() - scenarioStarted, steps: (scenario.steps ?? []).length });
  }

  // ONE STEP: fire its stimulus through the page, then judge — keys, renders, docks — here.
  async function runStep(st, seed) {
    const stimulus = st.emit || st.provide || st.click;
    const budgetMs = st.__budgetMs ?? (st.__mutant ? 300 : 2000);
    const settleStarted = Date.now();
    try {
      await client.fire('step', {
        ...(st.__seedNow ? { seedNow: seed } : {}),
        ...(st.emit ? { emit: { slot: st.emit.slot, event: st.emit.event, ...(st.emit.detail !== undefined ? { detail: st.emit.detail } : {}) } } : st.provide ? { provide: st.provide } : st.click ? { click: String(st.click) } : {}),
        budgetMs,
      });
    } catch (e) {
      if (e instanceof LabUnreachable) {
        if (ENVIRONMENTAL.test(e.message) || /Execution context was destroyed|stopped answering/.test(e.message)) throw e;
      }
      if (e instanceof LabRefusal && e.code === 'refused') return { error: e.message.replace(/^fire: /, ''), mismatches: [] };
      const msg = String(e.message).replace(/^fire: /, '').replace(/^fire threw: /, '');
      return { error: `the step threw in the page, so it did not run: ${msg.split('\n')[0]}`, threw: true, mismatches: [] };
    }
    if (!stimulus && !Object.keys(st.expectRender ?? {}).length) {
      return { error: 'a step must `emit`, `provide`, `click`, or assert with `expectRender`' };
    }
    const expect = Object.entries(st.expect ?? {});
    let keys = {};
    await settled(async () => {
      keys = (await read('keys')) ?? {};
      return expect.every(([key, expected]) => same(expected, keys[key]));
    }, budgetMs);
    const mismatches = expect.map(([key, expected]) => ({ key, expected, actual: keys[key] })).filter((m) => !same(m.expected, m.actual));

    const wantsOf = (want) => (typeof want === 'string' ? { text: want } : want);
    const renders = Object.entries(st.expectRender ?? {});
    const look = async (slot, wants) => ({
      text: await read(`render.${slot}`),
      dock: wants.in != null ? await read(`dock.${slot}`) : null,
    });
    await settled(async () => {
      for (const [slot, want] of renders) {
        const wants = wantsOf(want);
        const { text, dock } = await look(slot, wants);
        if (text === null) return false;
        if (!((wants.text == null || contains(text, wants.text)) && (wants.notText == null || !contains(text, wants.notText)) && (wants.in == null || dock === wants.in))) return false;
      }
      return true;
    }, budgetMs);
    const renderMismatches = [];
    for (const [slot, want] of renders) {
      const wants = wantsOf(want);
      const { text, dock } = await look(slot, wants);
      if (text === null) {
        renderMismatches.push({ key: `render:${slot}`, expected: want, actual: 'nothing mounted under that slot' });
        continue;
      }
      if (wants.text != null && !contains(text, wants.text)) renderMismatches.push({ key: `render:${slot}`, expected: `text containing ${JSON.stringify(wants.text)}`, actual: text });
      if (wants.notText != null && contains(text, wants.notText)) renderMismatches.push({ key: `render:${slot}`, expected: `text NOT containing ${JSON.stringify(wants.notText)}`, actual: text });
      if (wants.in != null && dock !== wants.in) {
        renderMismatches.push({ key: `render:${slot}`, expected: `rendered inside dock ${wants.in}`, actual: dock ? `rendered inside dock ${dock}` : 'rendered outside every dock' });
      }
    }
    if (!expect.length && !renders.length && st.expectCalls === undefined) {
      return { error: 'a step must assert something — `expect` a region key, `expectRender` an island, or `expectCalls` the backend' };
    }
    const alive = await read('alive');
    const surface = st.__trace ? await read('surface') : null;
    const settleMs = mismatches.length || renderMismatches.length ? null : Date.now() - settleStarted;
    return { mismatches: [...mismatches, ...renderMismatches], alive, surface, settleMs };
  }

  // Back to the lane's own view — composition, null island, world — for the ledgers below and the next
  // check on this pooled page.
  await quiet(client.fire('restore', { id }));
  const scenariosMs = Date.now() - laneStarted;
  await sleep(300);
  const provenance = (await quiet(read('host-calls'))) ?? [];
  const outbound = (await quiet(read('outbound'))) ?? [];
  const channels = await read('channels');
  const held = (await quiet(read('held'))) ?? [];
  client.close();
  const chart = !chartWith
    ? null
    : await page
        .evaluate(
          ({ rid, evidence }) => (typeof window.__motuLagoonChart === 'function' ? window.__motuLagoonChart(rid, evidence) : null),
          { rid: id, evidence: { flows: { [id]: chartWith.flows }, scenarios: chartWith.scenarios } },
        )
        .catch((err) => ({ error: String(err?.message ?? err) }));
  return { flows: out, suspects, diagnostics, channels, provenance, outbound, held, renderOutputs, chart, timings, scenariosMs };
}
