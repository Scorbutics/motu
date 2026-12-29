// RECIPES: how a native app's starting state (a snapshot, AppData) is REACHED.
//
// A state is SET from its snapshot whenever a page, a check or an agent opens it — fast, and the same each
// time. A snapshot is honest the day it is taken and goes stale silently: a migration, a changed import, a
// renamed screen, and it describes a state today's app no longer produces. So each state may declare its
// RECIPE: the state it starts from (`from`, another recipe's, or none: a fresh install) and the steps
// that reach it, written in the APP's lab verbs (the lab protocol: enter, fire, expect facts). The states
// form a tree rooted in a fresh install.
//
//   // src/screens/screens.evidence.ts
//   export const recipes = {
//     demo: { steps: [{ fire: { action: 'import', params: { archive: '…' } }, expect: { projects: 1 } }] },
//     'project-open': { from: 'demo', steps: [{ fire: { action: 'tap', params: { text: 'Project' } }, expect: { screen: 'RootActivity' } }] },
//   };
//
// A recipe starts by entering the app's `open` state (AppLab: the app opened on the data it has; `fresh`
// when it has no `from`), unless it says otherwise with `enter`. Then:
//   - `motu renderer snapshot <name> --recipe` MAKES the snapshot by its recipe (from the parent's own
//     snapshot), and records which recipe made it;
//   - `motu renderer reach` PROVES every state reachable: each recipe replayed from its parent as REACHED in
//     the same run, from a fresh install down, and what it reached compared with the stored snapshot by
//     their fingerprints (AppData.fingerprint: files, database schemas and row counts, the screen).
//
// Recipes are integration testing, bounded: one edge per state, run to keep the SET states truthful.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { LabClient, readManifest, plainManifest, runLabFlows, checkFlows, LabUnreachable } from '@motujs/lab';
import { connectChannel } from '@motujs/lab/node';
import { HARNESS } from '../commands/verify/island-runtime.mjs';
import { hubFingerprint, hubSnapshotSession, hubStartSession, hubStopSession, snapshotRoot } from './renderer-hub.mjs';

/** What a reach keeps of each state it reached: `<name>.reached`, beside the stored one. */
export const REACHED = '.reached';

/** The recipes a screens.evidence.ts declares, as a list in declaration order ([] when none). */
export function readRecipes(file) {
  if (!existsSync(file)) return [];
  const res = spawnSync(process.execPath, ['--import', 'tsx', HARNESS, '', file, 'native', 'recipes'], {
    encoding: 'utf8', cwd: resolve(dirname(HARNESS), '../..'), env: { ...process.env },
  });
  if (res.status !== 0) throw new Error(`could not read the recipes in ${file}: ${(res.stderr || '').trim().split('\n').pop()}`);
  const raw = JSON.parse((res.stdout || '').trim().split('\n').filter(Boolean).pop() ?? '{}').recipes ?? {};
  const list = Array.isArray(raw) ? raw.map((r) => [r.keeps ?? r.name, r]) : Object.entries(raw);
  return list.map(([name, r]) => normalize(name, r));
}

function normalize(name, r) {
  const from = r.from ?? null;
  return {
    name,
    from,
    // The app opened on what it has: a fresh install at the root, the parent's data otherwise.
    enter: r.enter ?? { state: 'open', params: from ? {} : { fresh: true } },
    steps: r.steps ?? [],
  };
}

/** A recipe's identity: what it does, so a snapshot made by an older version of it is known as such. */
export function recipeHash(recipe) {
  return createHash('sha256').update(JSON.stringify({ from: recipe.from, enter: recipe.enter, steps: recipe.steps })).digest('hex').slice(0, 12);
}

/**
 * Recipes in an order where each comes after the one it starts from. Problems: a `from` that names
 * itself through others (a cycle), or a state no recipe reaches (its stored snapshot is then the start,
 * and the chain is not proved from a fresh install).
 */
export function recipeOrder(recipes) {
  const byName = new Map(recipes.map((r) => [r.name, r]));
  const out = [];
  const problems = [];
  const state = new Map();
  const visit = (r, path) => {
    if (state.get(r.name) === 'done') return;
    if (state.get(r.name) === 'visiting') { problems.push({ level: 'error', recipe: r.name, message: `its recipes start from each other: ${[...path, r.name].join(' → ')}` }); return; }
    state.set(r.name, 'visiting');
    if (r.from && byName.has(r.from)) visit(byName.get(r.from), [...path, r.name]);
    state.set(r.name, 'done');
    out.push(r);
  };
  for (const r of recipes) visit(r, []);
  for (const r of recipes) {
    if (r.from && !byName.has(r.from)) problems.push({ level: 'warn', recipe: r.name, message: `starts from "${r.from}", which no recipe reaches: started from its stored snapshot, so this chain is not proved from a fresh install` });
  }
  return { order: out, problems };
}

/** A snapshot's own record (.motu-snapshot.json), or null. */
export function snapshotMeta(app, name, root = snapshotRoot()) {
  try { return JSON.parse(readFileSync(join(root, app, name, '.motu-snapshot.json'), 'utf8')); } catch { return null; }
}

function stampMeta(app, name, recipe, root = snapshotRoot()) {
  const file = join(root, app, name, '.motu-snapshot.json');
  const meta = JSON.parse(readFileSync(file, 'utf8'));
  meta.recipe = { name: recipe.name, from: recipe.from, hash: recipeHash(recipe), made: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(meta, null, 2) + '\n');
}

/**
 * Runs [recipe] on a renderer of its own (a hub session, held for the run), started from [start] (a
 * snapshot name, or null: a fresh install). Keeps what it reached as [keepAs] when given. Resolves with
 * { report, fingerprint, manifest, kept } — `report` the lab judge's, `fingerprint` the data reached.
 */
export async function runRecipe({ hub, app, recipe, start, keepAs = null, onStep = () => {} }) {
  const session = `recipe-${recipe.name.replace(/[^a-z0-9]/g, '')}-${randomBytes(3).toString('hex')}`;
  onStep(`starting ${app}${start ? ` from ${start}` : ' as a fresh install'}`);
  let started;
  try {
    started = await hubStartSession(hub, app, { snapshot: start ?? undefined, session, hold: true });
  } catch (err) {
    return { couldNotRun: `could not start the app${start ? ` from "${start}"` : ''}: ${err.message}`, notFound: err.status === 404 };
  }
  try {
    if (!started.lab) return { couldNotRun: `${app} serves no lab: a recipe is written in the app's lab verbs (add <motuHome>/android/lab/MotuAppLab.kt — the lab-build skill writes one)` };
    const report = await playOnLab(started.lab, recipe);
    const out = { report, manifest: report.manifest ? plainManifest(report.manifest) : null };
    const flow = report.flows[0];
    if (report.exit !== 0 || flow?.status !== 'held') return out;
    onStep('reading what it reached');
    out.fingerprint = await hubFingerprint(hub, app, { snapshot: start ?? undefined, session });
    if (keepAs) {
      onStep(`keeping it as "${keepAs}"`);
      out.kept = await hubSnapshotSession(hub, app, keepAs, { from: start ?? undefined, session });
      stampMeta(app, keepAs, recipe);
    }
    return out;
  } finally {
    await hubStopSession(hub, app, { snapshot: start ?? undefined, session }).catch(() => {});
  }
}

/**
 * Plays [recipe] through the lab listening on [labPort] — a recipe's own renderer, or a page's phone
 * (`/__hub/play`). The lab judge's report.
 */
export async function playOnLab(labPort, recipe) {
  let client;
  try {
    return await runLabFlows({
      open: async () => {
        client = new LabClient(await connectChannel('127.0.0.1', labPort), { timeoutMs: 120_000 });
        await client.describe();
        return client;
      },
      flows: { [recipe.name]: { enter: recipe.enter, steps: recipe.steps } },
      // A recipe proves a path, it is not judged by mutation; and an app's verb waits for its own work (an
      // import, a page opening) before it answers, so a fact is given a moment, not a minute, to settle.
      mutate: false,
      // The phone is where the recipe starts (its parent's snapshot): a `reset` would be a fresh install.
      fresh: true,
      budgetMs: 5000,
    });
  } finally {
    client?.close?.();
  }
}

/** Why a recipe run did not hold, in one line (or null when it held). */
export function recipeFailure(run) {
  if (run.couldNotRun) return { exit: 2, why: run.couldNotRun };
  const r = run.report;
  if (r.error) return { exit: r.exit || 2, why: r.error };
  const errors = r.static.filter((f) => f.level === 'error');
  if (errors.length) return { exit: 1, why: `the app's lab does not have what it uses: ${errors.map((f) => f.message).join('; ')}` };
  const f = r.flows[0];
  if (!f) return { exit: 2, why: 'nothing ran' };
  if (f.status === 'held') return null;
  const bad = f.steps.find((s) => s.error || s.mismatches?.length);
  const at = bad ? `step ${bad.step}: ` : '';
  const what = bad?.error ?? bad?.mismatches?.map((m) => `${m.fact} read ${JSON.stringify(m.actual)}, expected ${JSON.stringify(m.expected)}`).join('; ') ?? f.error;
  return { exit: f.status === 'could-not-run' ? 2 : 1, why: `${at}${what}` };
}

/**
 * How what a recipe reached differs from what its snapshot holds, as lines (none: the same state). The
 * app version is said apart: data written by an older app, opened by a newer one, is an upgrade.
 */
export function compareFingerprints(stored, reached) {
  const out = [];
  const list = (xs, n = 4) => xs.slice(0, n).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '');
  const sf = new Set(stored.files ?? []);
  const rf = new Set(reached.files ?? []);
  const missing = [...sf].filter((f) => !rf.has(f));
  const extra = [...rf].filter((f) => !sf.has(f));
  if (missing.length) out.push(`${missing.length} file(s) the snapshot holds and the recipe did not reach: ${list(missing)}`);
  if (extra.length) out.push(`${extra.length} file(s) the recipe reached and the snapshot does not hold: ${list(extra)}`);
  const sd = stored.databases ?? {};
  const rd = reached.databases ?? {};
  for (const db of new Set([...Object.keys(sd), ...Object.keys(rd)])) {
    const a = sd[db];
    const b = rd[db];
    if (!a) { out.push(`database ${db}: reached, not in the snapshot`); continue; }
    if (!b) { out.push(`database ${db}: in the snapshot, not reached`); continue; }
    if (a.version !== b.version) out.push(`database ${db}: schema version ${a.version} in the snapshot, ${b.version} reached`);
    for (const t of new Set([...Object.keys(a.tables ?? {}), ...Object.keys(b.tables ?? {})])) {
      const x = a.tables?.[t];
      const y = b.tables?.[t];
      if (x === undefined) out.push(`database ${db}: table ${t} reached, not in the snapshot`);
      else if (y === undefined) out.push(`database ${db}: table ${t} in the snapshot, not reached`);
      else if (x !== y) out.push(`database ${db}: table ${t} has ${x} row(s) in the snapshot, ${y} reached`);
    }
  }
  const sa = (stored.activities ?? []).join(' > ');
  const ra = (reached.activities ?? []).join(' > ');
  if (sa !== ra) out.push(`the snapshot opens on ${sa || 'no screen'}, the recipe reached ${ra || 'no screen'}`);
  return out;
}

/** The app versions two fingerprints were written by, when they differ: "1.2 (12) → 1.3 (13)". */
export function versionChange(stored, reached) {
  const v = (f) => f?.app ? `${f.app.version ?? '?'} (${f.app.code ?? '?'})` : null;
  const a = v(stored);
  const b = v(reached);
  return a && b && a !== b ? `${a} → ${b}` : null;
}

/**
 * Where a project's states cache the app's manifest: beside screens.evidence.ts, named as `motu lab` names
 * its own (`<product>.manifest.generated.json`), so both read one cache the same way.
 */
export const manifestCache = (evidenceFile, product) => join(dirname(evidenceFile), `${product}.manifest.generated.json`);

export function writeManifestCache(evidenceFile, manifest) {
  const file = manifestCache(evidenceFile, manifest.product);
  const text = JSON.stringify({
    $generated: 'by `motu renderer reach` / `snapshot --recipe` / `states --live` from the app\'s own lab `describe` — do not edit; refreshed on every run that reaches it',
    ...manifest,
  }, null, 2) + '\n';
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
}

/** The one cached manifest beside [evidenceFile], or null (none, or several: which is the app's is unknown). */
export function readManifestCache(evidenceFile) {
  try {
    const dir = dirname(evidenceFile);
    const found = readdirSync(dir).filter((f) => f.endsWith('.manifest.generated.json'));
    if (found.length !== 1) return null;
    const { $generated, ...m } = JSON.parse(readFileSync(join(dir, found[0]), 'utf8'));
    return readManifest(m);
  } catch {
    return null;
  }
}

/**
 * WHAT IS WIRED: the project's native states, each with how it is SET (a snapshot: made by its recipe,
 * by hand, or missing) and how it is REACHED (its recipe, and whether every verb that recipe uses is one
 * the app's lab declares); then the app's own verbs, each with what uses it. [manifest]: the app's
 * (live, or the cached one); null when the app serves no lab.
 */
export function wiredReport({ app, screens, recipes, manifest, root = snapshotRoot() }) {
  const byName = new Map(recipes.map((r) => [r.name, r]));
  const uses = new Map();
  const use = (kind, name, by) => {
    const k = `${kind} ${name}`;
    if (!uses.has(k)) uses.set(k, new Set());
    uses.get(k).add(by);
  };
  for (const r of recipes) {
    use('state', r.enter.state, `recipe ${r.name}`);
    for (const s of r.steps) {
      if (s.fire) use('action', s.fire.action, `recipe ${r.name}`);
      for (const f of Object.keys(s.expect ?? {})) use('fact', f, `recipe ${r.name}`);
    }
  }
  const findings = manifest ? checkFlows(Object.fromEntries(recipes.map((r) => [r.name, { enter: r.enter, steps: r.steps }])), manifest) : [];
  const statesSeen = new Set();
  const states = [];
  const add = (name, screen) => {
    if (statesSeen.has(name)) return;
    statesSeen.add(name);
    const meta = name ? snapshotMeta(app, name, root) : null;
    const recipe = name ? byName.get(name) : null;
    const set = !name ? 'a fresh install'
      : !meta ? 'no snapshot yet'
      : meta.recipe ? (recipe && meta.recipe.hash !== recipeHash(recipe) ? `snapshot made by an OLDER version of its recipe (${meta.recipe.made?.slice(0, 10)})` : `snapshot made by its recipe (${meta.recipe.made?.slice(0, 10)})`)
      : `snapshot made by hand (${meta.saved?.slice(0, 10) ?? '?'}): not proved reachable`;
    const broken = findings.filter((f) => f.flow === name && f.level === 'error').map((f) => f.message);
    states.push({ name: name ?? '(fresh install)', screens: screen ? [screen] : [], set, recipe: recipe ?? null, wired: !recipe ? null : !manifest ? false : broken.length === 0, broken });
  };
  for (const s of screens) if (s.native) add(s.snapshot ?? null, s.id);
  for (const r of recipes) add(r.name, null);
  for (const s of states) for (const sc of screens) if (sc.native && (sc.snapshot ?? '(fresh install)') === s.name && !s.screens.includes(sc.id)) s.screens.push(sc.id);
  const verbs = [];
  if (manifest) {
    for (const [kind, table] of [['state', manifest.states], ['action', manifest.actions], ['fact', manifest.facts]]) {
      for (const [name, def] of Object.entries(table)) verbs.push({ kind, name, params: def.params ?? null, type: def.type ?? null, usedBy: [...(uses.get(`${kind} ${name}`) ?? [])] });
    }
  }
  const missing = [...uses.entries()].filter(([k]) => {
    const [kind, name] = k.split(' ');
    return !manifest || !(manifest[`${kind}s`] ?? {})[name];
  }).map(([k, by]) => ({ verb: k, usedBy: [...by] }));
  return { states, verbs, missing, capabilities: manifest?.capabilities ?? [], product: manifest?.product ?? null };
}

export { LabUnreachable };
