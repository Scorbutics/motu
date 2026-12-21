// `motu renderer reach | states | snapshot <name> --recipe`: a native app's STATES, how each is set and
// how each is reached (lib/recipes.mjs).
//
//   motu renderer states [--live] [--json]       each state: its snapshot (made by its recipe, by hand, or
//                                                 missing), its recipe, and whether every verb that recipe
//                                                 uses is WIRED (the app's lab declares it); then the
//                                                 app's own verbs and what uses each
//   motu renderer reach [<state>…] [--json]      every recipe replayed from a fresh install down, each
//                                                 compared with its stored snapshot — 0 reachable and the
//                                                 same · 1 a recipe no longer reaches its state · 2 could
//                                                 not run. A stale snapshot (reached, but different) warns.
//   motu renderer snapshot <name> --recipe       makes snapshot <name> by its recipe (its parent made first
//                                                 when it has none yet)
import { color, paths } from '../lib/util.mjs';
import { declaredScreens } from '../lib/screens.mjs';
import { hubAt, hubStartSession, hubStopSession, snapshotRoot, snapshotsOf, startHub } from '../lib/renderer-hub.mjs';
import {
  REACHED, compareFingerprints, readManifestCache, readRecipes, recipeFailure, recipeOrder, runRecipe, snapshotMeta,
  versionChange, wiredReport, writeManifestCache,
} from '../lib/recipes.mjs';
import { screenFlowsFile } from './verify/screens-runtime.mjs';
import { LabClient, readManifest, plainManifest } from '@motujs/lab';
import { connectChannel } from '@motujs/lab/node';
import { PORT, registerThisProject, rendererOrigins } from './renderer.mjs';

/** The hub on PORT, or one started here for this run (closed by the returned `done`). */
async function withHub(app) {
  if (await hubAt(PORT)) return { port: PORT, done: async () => {} };
  const hub = startHub({ port: PORT, origins: rendererOrigins(), spares: false, idleMs: 0 });
  await hub.listening;
  return { port: PORT, done: () => hub.close() };
}

const say = (s) => process.stderr.write(color.dim(`  ${s}\n`));

/** `motu renderer reach [<state>…]` */
export async function reachCommand(argv) {
  const app = await registerThisProject();
  const file = screenFlowsFile();
  const recipes = readRecipes(file);
  const asked = argv._.slice(1).map(String);
  const results = [];
  const finish = (exit) => {
    if (argv.json) console.log(JSON.stringify({ exit, app: app.id, results }, null, 2));
    process.exit(exit);
  };
  if (!recipes.length) {
    console.error(color.red(`✗ no recipes in ${paths.rel(file)} — nothing was replayed, so no state is proved reachable`));
    console.error(color.dim('  export const recipes = { <state>: { from?: <state>, steps: [ { fire: { action, params }, expect: { <fact>: … } } ] } }'));
    finish(1);
  }
  const unknown = asked.filter((n) => !recipes.some((r) => r.name === n));
  if (unknown.length) { console.error(color.red(`✗ no recipe for ${unknown.join(', ')} (recipes: ${recipes.map((r) => r.name).join(', ')})`)); finish(1); }
  const { order, problems } = recipeOrder(recipes);
  for (const p of problems) console.log(`${p.level === 'error' ? color.red('✗') : color.yellow('!')} ${p.recipe}: ${p.message}`);
  if (problems.some((p) => p.level === 'error')) finish(1);
  // The states asked for and the ones they start from: a chain is proved from its root.
  const needed = new Set();
  const byName = new Map(recipes.map((r) => [r.name, r]));
  const need = (n) => { if (needed.has(n)) return; needed.add(n); const r = byName.get(n); if (r?.from && byName.has(r.from)) need(r.from); };
  for (const n of asked.length ? asked : recipes.map((r) => r.name)) need(n);

  const hub = await withHub(app);
  let exit = 0;
  const reached = new Set();
  try {
    for (const r of order.filter((x) => needed.has(x.name))) {
      const started = Date.now();
      let start = null;
      if (r.from) {
        if (reached.has(r.from)) start = `${r.from}${REACHED}`;
        else if (byName.has(r.from)) {
          results.push({ state: r.name, status: 'not-run', why: `its parent "${r.from}" was not reached` });
          console.log(`${color.red('✗')} ${color.bold(r.name)}  not run: its parent "${r.from}" was not reached`);
          exit = Math.max(exit, 1);
          continue;
        } else if (snapshotsOf(app.id).includes(r.from)) start = r.from;
        else {
          results.push({ state: r.name, status: 'could-not-run', why: `it starts from "${r.from}", which has no recipe and no snapshot` });
          console.log(`${color.red('✗')} ${color.bold(r.name)}  could not run: it starts from "${r.from}", which has no recipe and no snapshot`);
          exit = 2;
          continue;
        }
      }
      const run = await runRecipe({ hub: hub.port, app: app.id, recipe: r, start, keepAs: `${r.name}${REACHED}`, onStep: say });
      if (run.manifest) writeManifestCache(file, run.manifest);
      const failed = recipeFailure(run);
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      if (failed) {
        exit = failed.exit === 1 ? 1 : Math.max(exit, failed.exit);
        results.push({ state: r.name, status: failed.exit === 1 ? 'unreachable' : 'could-not-run', why: failed.why });
        console.log(`${color.red('✗')} ${color.bold(r.name)}  ${failed.exit === 1 ? 'NOT REACHED' : 'could not run'} (${secs}s): ${failed.why}`);
        continue;
      }
      reached.add(r.name);
      const meta = snapshotMeta(app.id, r.name);
      const diffs = meta?.fingerprint ? compareFingerprints(meta.fingerprint, run.fingerprint) : null;
      const upgrade = meta?.fingerprint ? versionChange(meta.fingerprint, run.fingerprint) : null;
      const how = start ? `from ${start.replace(REACHED, '')}` : 'from a fresh install';
      if (!meta) {
        results.push({ state: r.name, status: 'reached', stored: false });
        console.log(`${color.green('✓')} ${color.bold(r.name)}  reached ${how} (${secs}s) ${color.dim(`— no snapshot stored: make it with motu renderer snapshot ${r.name} --recipe`)}`);
      } else if (!diffs) {
        results.push({ state: r.name, status: 'reached', stored: true, compared: false });
        console.log(`${color.green('✓')} ${color.bold(r.name)}  reached ${how} (${secs}s) ${color.dim('— its snapshot has no fingerprint (taken before motu kept one): not compared')}`);
      } else if (diffs.length) {
        results.push({ state: r.name, status: 'stale', differences: diffs, upgrade });
        console.log(`${color.yellow('!')} ${color.bold(r.name)}  reached ${how} (${secs}s), and its snapshot is STALE — it holds what today's app no longer reaches:`);
        for (const d of diffs) console.log(color.dim(`    ${d}`));
        if (upgrade) console.log(color.dim(`    (the snapshot was written by the app ${upgrade})`));
        console.log(color.dim(`    make it again: motu renderer snapshot ${r.name} --recipe`));
      } else {
        results.push({ state: r.name, status: 'reached', stored: true, compared: true, upgrade });
        console.log(`${color.green('✓')} ${color.bold(r.name)}  reached ${how} (${secs}s), the same as its snapshot${upgrade ? color.dim(` (written by the app ${upgrade})`) : ''}`);
      }
    }
  } finally {
    await hub.done();
  }
  // What is set and never proved: snapshots no recipe reaches.
  const handMade = snapshotsOf(app.id).filter((n) => !n.endsWith(REACHED) && !byName.has(n));
  for (const n of handMade) console.log(`${color.yellow('!')} ${color.bold(n)}  a snapshot no recipe reaches: set, never proved reachable`);
  finish(exit);
}

/** `motu renderer snapshot <name> --recipe` */
export async function snapshotByRecipe(name) {
  const app = await registerThisProject();
  const file = screenFlowsFile();
  const recipes = readRecipes(file);
  const byName = new Map(recipes.map((r) => [r.name, r]));
  if (!byName.has(name)) { console.error(color.red(`✗ no recipe for "${name}" in ${paths.rel(file)} (recipes: ${[...byName.keys()].join(', ') || 'none'})`)); process.exit(1); }
  const { problems } = recipeOrder(recipes);
  if (problems.some((p) => p.level === 'error')) { for (const p of problems) console.error(color.red(`✗ ${p.recipe}: ${p.message}`)); process.exit(1); }
  const hub = await withHub(app);
  try {
    const make = async (n) => {
      const r = byName.get(n);
      // From the parent's own snapshot: the canonical one; made first by its recipe when missing.
      if (r.from && !snapshotsOf(app.id).includes(r.from)) {
        if (!byName.has(r.from)) throw Object.assign(new Error(`"${n}" starts from "${r.from}", which has no snapshot and no recipe`), { exit: 2 });
        console.log(color.dim(`  "${r.from}" has no snapshot yet: made first`));
        await make(r.from);
      }
      const run = await runRecipe({ hub: hub.port, app: app.id, recipe: r, start: r.from, keepAs: n, onStep: say });
      if (run.manifest) writeManifestCache(file, run.manifest);
      const failed = recipeFailure(run);
      if (failed) throw Object.assign(new Error(`"${n}": ${failed.why}`), { exit: failed.exit });
      console.log(`${color.green('✓')} ${app.id}: snapshot "${n}" made by its recipe — ${run.kept.files} file(s), ${(run.kept.bytes / 1048576).toFixed(1)} MB${run.kept.activities?.length ? `, opens on ${run.kept.activities.join(' > ')}` : ''}`);
    };
    await make(name);
  } catch (err) {
    console.error(color.red(`✗ ${err.message}`));
    await hub.done();
    process.exit(err.exit ?? 1);
  }
  await hub.done();
}

/** `motu renderer states [--live]` */
export async function statesCommand(argv) {
  const app = await registerThisProject();
  const file = screenFlowsFile();
  const recipes = readRecipes(file);
  const screens = declaredScreens()?.screens ?? [];
  let manifest = readManifestCache(file);
  let source = manifest ? 'cached' : null;
  if (argv.live) {
    const hub = await withHub(app);
    const session = `states-${Date.now().toString(36)}`;
    try {
      const started = await hubStartSession(hub.port, app.id, { session, hold: true });
      if (started.lab) {
        const client = new LabClient(await connectChannel('127.0.0.1', started.lab));
        manifest = readManifest((await client.request('describe')).manifest);
        client.close?.();
        writeManifestCache(file, plainManifest(manifest));
        source = 'live';
      } else { manifest = null; source = 'none'; }
    } finally {
      await hubStopSession(hub.port, app.id, { session }).catch(() => {});
      await hub.done();
    }
  }
  const report = wiredReport({ app: app.id, screens, recipes, manifest, root: snapshotRoot() });
  if (argv.json) { console.log(JSON.stringify({ app: app.id, manifest: source, ...report }, null, 2)); return; }
  console.log(`${color.bold(app.id)} — ${manifest ? `lab "${report.product}" (${source === 'live' ? 'read from the running app' : 'cached: --live reads it from the app'})` : color.yellow('no lab known: the app serves none, or nothing has read it yet (--live)')}`);
  console.log(color.bold('\n  STATES'));
  for (const s of report.states) {
    const mark = s.recipe ? (!manifest ? color.yellow('?') : s.wired ? color.green('✓') : color.red('✗')) : s.name === '(fresh install)' ? color.green('✓') : color.yellow('!');
    console.log(`  ${mark} ${color.bold(s.name)}${s.screens.length ? color.dim(`  screen${s.screens.length > 1 ? 's' : ''} ${s.screens.join(', ')}`) : ''}`);
    console.log(`      set:     ${s.set}`);
    if (s.recipe) {
      const steps = [`${s.recipe.enter.state}${Object.keys(s.recipe.enter.params ?? {}).length ? ` ${JSON.stringify(s.recipe.enter.params)}` : ''}`,
        ...s.recipe.steps.map((st) => st.fire ? `${st.fire.action}${st.fire.params ? ` ${JSON.stringify(st.fire.params)}` : ''}` : st.advance !== undefined ? `advance ${st.advance}` : 'read')];
      console.log(`      reached: ${s.recipe.from ? `from ${s.recipe.from}` : 'from a fresh install'}: ${steps.join(' → ')}`);
      if (s.wired === false && !manifest) console.log(color.yellow('      wired:   unknown — no lab manifest read yet'));
      for (const b of s.broken) console.log(color.red(`      not wired: ${b}`));
    } else if (s.name !== '(fresh install)') console.log(color.yellow('      reached: no recipe — set, never proved reachable'));
  }
  if (manifest) {
    console.log(color.bold('\n  THE APP\'S VERBS') + color.dim(`  (capabilities: ${report.capabilities.join(', ') || 'none'})`));
    for (const v of report.verbs) {
      const sig = v.kind === 'fact' ? `: ${typeof v.type === 'string' ? v.type : JSON.stringify(v.type)}` : Object.keys(v.params ?? {}).length ? ` {${Object.entries(v.params).map(([k, t]) => `${k}: ${typeof t === 'string' ? t : JSON.stringify(t)}`).join(', ')}}` : '';
      console.log(`  ${v.usedBy.length ? color.green('●') : color.dim('○')} ${v.kind.padEnd(6)} ${v.name}${color.dim(sig)}${v.usedBy.length ? color.dim(`  used by ${v.usedBy.join(', ')}`) : color.dim('  unused by any recipe')}`);
    }
  }
  if (manifest && report.missing.length) {
    console.log(color.bold('\n  NOT WIRED') + color.dim('  (used by a recipe, not declared by the app\'s lab)'));
    for (const m of report.missing) console.log(`  ${color.red('✗')} ${m.verb}  ${color.dim(`used by ${m.usedBy.join(', ')}`)}`);
  }
}

/**
 * `motu renderer recipes --json`: each recipe's name, parent and the lab verbs it relies on — never its
 * params. `--full`: the recipes whole, params included — for the hub, which plays one on a page's phone
 * (`/__hub/play`) and never hands them to the page.
 */
export function recipesCommand(argv = {}) {
  const recipes = readRecipes(screenFlowsFile());
  if (argv.full) return void console.log(JSON.stringify({ recipes }));
  const uses = (r) => {
    const seen = new Map();
    const add = (kind, name) => seen.set(`${kind} ${name}`, { kind, name });
    add('state', r.enter.state);
    for (const s of r.steps) {
      if (s.fire) add('action', s.fire.action);
      for (const f of Object.keys(s.expect ?? {})) add('fact', f);
    }
    return [...seen.values()];
  };
  console.log(JSON.stringify({ recipes: recipes.map((r) => ({ name: r.name, from: r.from, uses: uses(r) })) }));
}
