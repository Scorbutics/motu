// Recipes — how a native app's snapshot is REACHED from its parent, in the app's lab verbs — and the
// reachability check's pieces: their order, a run through the hub, what a failure says, how two states'
// fingerprints differ, and what is wired.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startHub, hubStartSession, hubStopSession, hubAt } from '../src/lib/renderer-hub.mjs';
import { readManifest } from '@motujs/lab';
import { compareFingerprints, recipeFailure, recipeHash, recipeOrder, runRecipe, snapshotMeta, versionChange, wiredReport } from '../src/lib/recipes.mjs';

const FAKE = resolve(import.meta.dirname, 'fixtures/hub/fake-renderer.mjs');
const dir = mkdtempSync(join(tmpdir(), 'motu-recipes-'));
const snapshots = join(dir, 'snapshots');
process.env.MOTU_SNAPSHOTS = snapshots;

/** An app whose motu home has a lab (a `lab` folder beside its run-renderer script), or not. */
function app(id, { lab = true } = {}) {
  const home = join(dir, id);
  mkdirSync(home, { recursive: true });
  if (lab) mkdirSync(join(home, 'lab'), { recursive: true });
  const file = join(home, 'run-renderer.sh');
  writeFileSync(file, `#!/usr/bin/env sh\nFAKE_APP=${id} exec "${process.execPath}" "${FAKE}" "$@"\n`);
  chmodSync(file, 0o755);
  return { id, script: file, aliases: [] };
}
const recipe = (name, from, steps, enter) => ({ name, from, enter: enter ?? { state: 'open', params: from ? {} : { fresh: true } }, steps });

test('recipes are run parent first; a cycle is refused and a parent no recipe reaches is said', () => {
  const r = [recipe('c', 'b', []), recipe('b', 'a', []), recipe('a', null, [])];
  assert.deepEqual(recipeOrder(r).order.map((x) => x.name), ['a', 'b', 'c']);
  assert.deepEqual(recipeOrder(r).problems, []);
  const cycle = recipeOrder([recipe('x', 'y', []), recipe('y', 'x', [])]);
  assert.equal(cycle.problems[0].level, 'error');
  assert.match(cycle.problems[0].message, /start from each other/);
  const orphan = recipeOrder([recipe('z', 'hand-made', [])]);
  assert.equal(orphan.problems[0].level, 'warn');
  assert.match(orphan.problems[0].message, /no recipe reaches/);
  assert.notEqual(recipeHash(recipe('a', null, [])), recipeHash(recipe('a', null, [{ fire: { action: 'add' } }])), 'a recipe that changes is another recipe');
});

test('two fingerprints differ by files, rows, schema and screen — and the same state says nothing', () => {
  const base = { app: { version: '1.0', code: 1 }, files: ['files/a', 'files/b'], databases: { 'db.db': { version: 2, tables: { project: 1 } } }, activities: ['Root'] };
  assert.deepEqual(compareFingerprints(base, structuredClone(base)), []);
  const moved = { ...base, files: ['files/a', 'files/c'], databases: { 'db.db': { version: 3, tables: { project: 2, extra: 0 } } }, activities: ['Root', 'Game'] };
  const lines = compareFingerprints(base, moved);
  assert.ok(lines.some((l) => /1 file\(s\) the snapshot holds and the recipe did not reach: files\/b/.test(l)), lines.join('\n'));
  assert.ok(lines.some((l) => /1 file\(s\) the recipe reached and the snapshot does not hold: files\/c/.test(l)));
  assert.ok(lines.some((l) => /schema version 2 in the snapshot, 3 reached/.test(l)));
  assert.ok(lines.some((l) => /table project has 1 row\(s\) in the snapshot, 2 reached/.test(l)));
  assert.ok(lines.some((l) => /table extra reached, not in the snapshot/.test(l)));
  assert.ok(lines.some((l) => /opens on Root, the recipe reached Root > Game/.test(l)));
  assert.equal(versionChange(base, { ...base, app: { version: '1.1', code: 2 } }), '1.0 (1) → 1.1 (2)');
  assert.equal(versionChange(base, base), null);
});

test('a recipe that could not run is exit 2; one whose step reads otherwise is exit 1, naming the step', () => {
  assert.equal(recipeFailure({ couldNotRun: 'no lab' }).exit, 2);
  const report = (steps, status = 'failed') => ({ report: { exit: 1, static: [], flows: [{ status, steps }] } });
  const failed = recipeFailure(report([{ step: 1 }, { step: 2, mismatches: [{ fact: 'count', actual: 1, expected: 2 }] }]));
  assert.deepEqual(failed, { exit: 1, why: 'step 2: count read 1, expected 2' });
  assert.equal(recipeFailure(report([], 'held')), null);
  assert.equal(recipeFailure({ report: { exit: 1, static: [{ level: 'error', message: 'no action "nope"' }], flows: [] } }).exit, 1);
});

test('a recipe runs on a renderer of its own, keeps what it reached with its fingerprint, and a wrong one is not kept', async () => {
  const hub = startHub({ port: 0, registry: join(dir, 'none.json'), logDir: join(dir, 'logs'), snapshots, apps: [app('com.example.counter'), app('com.example.nolab', { lab: false })] });
  const port = await hub.listening;
  try {
    const twice = recipe('two', null, [{ fire: { action: 'add' } }, { fire: { action: 'add' }, expect: { count: 2 } }]);
    const run = await runRecipe({ hub: port, app: 'com.example.counter', recipe: twice, start: null, keepAs: 'two' });
    assert.equal(recipeFailure(run), null, JSON.stringify(run.report?.flows));
    assert.deepEqual(run.fingerprint.files, ['files/count.json']);
    const meta = snapshotMeta('com.example.counter', 'two');
    assert.equal(meta.recipe.name, 'two');
    assert.equal(meta.recipe.hash, recipeHash(twice), 'the snapshot says which recipe made it');
    assert.deepEqual(compareFingerprints(meta.fingerprint, run.fingerprint), []);
    assert.ok(run.manifest.actions.add, 'the manifest the app declared comes back');
    // From the snapshot: the parent's data is the start.
    const more = await runRecipe({ hub: port, app: 'com.example.counter', recipe: recipe('three', 'two', [{ fire: { action: 'add' }, expect: { count: 3 } }]), start: 'two' });
    assert.equal(recipeFailure(more), null, JSON.stringify(more.report?.flows));
    const wrong = await runRecipe({ hub: port, app: 'com.example.counter', recipe: recipe('bad', null, [{ fire: { action: 'add' }, expect: { count: 5 } }]), start: null, keepAs: 'bad' });
    assert.deepEqual(recipeFailure(wrong), { exit: 1, why: 'step 1: count read 1, expected 5' });
    assert.equal(snapshotMeta('com.example.counter', 'bad'), null, 'a recipe that did not hold keeps nothing');
    const none = await runRecipe({ hub: port, app: 'com.example.nolab', recipe: twice, start: null });
    assert.equal(recipeFailure(none).exit, 2);
    assert.match(none.couldNotRun, /serves no lab/);
    assert.equal((await hubAt(port)).apps.flatMap((a) => a.renderers).filter((r) => !r.spare && r.status !== 'stopped').length, 0, 'every recipe\'s renderer is stopped after it');
  } finally {
    await hub.close();
  }
});

test('a held session is the run\'s own renderer, with its lab; stopping the session stops only it', async () => {
  const hub = startHub({ port: 0, registry: join(dir, 'none2.json'), logDir: join(dir, 'logs2'), snapshots, apps: [app('com.example.held')] });
  const port = await hub.listening;
  try {
    const a = await hubStartSession(port, 'com.example.held', { session: 's1', hold: true });
    const b = await hubStartSession(port, 'com.example.held', { session: 's2', hold: true });
    assert.notEqual(a.port, b.port, 'two sessions, two phones');
    assert.ok(a.lab && b.lab && a.lab !== b.lab, 'each with its own lab');
    assert.equal(a.key, 'com.example.held');
    await hubStopSession(port, 'com.example.held', { session: 's1' });
    const left = (await hubAt(port)).apps[0].renderers.filter((r) => !r.spare && r.status === 'ready');
    assert.equal(left.length, 1);
    assert.equal(left[0].port, b.port);
  } finally {
    await hub.close();
  }
});

test('what is wired: each state with how it is set and the verbs its recipe uses, against the app\'s manifest', () => {
  const root = join(dir, 'wired');
  const keep = (name, meta) => { mkdirSync(join(root, 'com.example.w', name), { recursive: true }); writeFileSync(join(root, 'com.example.w', name, '.motu-snapshot.json'), JSON.stringify(meta)); };
  const made = recipe('made', null, [{ fire: { action: 'add' }, expect: { count: 1 } }]);
  const stale = recipe('stale', 'made', [{ fire: { action: 'nope' }, expect: { gone: 1 } }]);
  keep('made', { saved: '2026-12-18T00:00:00Z', recipe: { name: 'made', hash: recipeHash(made), made: '2026-12-18T00:00:00Z' } });
  keep('stale', { saved: '2026-12-18T00:00:00Z', recipe: { name: 'stale', hash: 'older', made: '2026-12-17T00:00:00Z' } });
  keep('hand', { saved: '2026-12-16T00:00:00Z' });
  const manifest = readManifest({ protocol: 1, product: 'counter', capabilities: [], states: { open: { params: { fresh: 'bool?' } } }, actions: { add: { params: {} } }, facts: { count: { type: 'int' } } });
  const screens = [{ id: 'app', native: true }, { id: 'made', native: true, snapshot: 'made' }, { id: 'hand', native: true, snapshot: 'hand' }];
  const r = wiredReport({ app: 'com.example.w', screens, recipes: [made, stale], manifest, root });
  const by = Object.fromEntries(r.states.map((s) => [s.name, s]));
  assert.equal(by['(fresh install)'].set, 'a fresh install');
  assert.match(by.made.set, /made by its recipe/);
  assert.equal(by.made.wired, true);
  assert.match(by.stale.set, /OLDER version of its recipe/);
  assert.equal(by.stale.wired, false);
  assert.ok(by.stale.broken.length, 'its recipe names verbs the app does not declare');
  assert.match(by.hand.set, /made by hand.*not proved reachable/);
  assert.deepEqual(r.missing.map((m) => m.verb).sort(), ['action nope', 'fact gone']);
  assert.deepEqual(r.verbs.find((v) => v.name === 'add').usedBy, ['recipe made']);
  assert.equal(wiredReport({ app: 'com.example.w', screens, recipes: [made], manifest: null, root }).states.find((s) => s.name === 'made').wired, false, 'no lab known: nothing is wired');
});

test('the hub tells a page which verbs each recipe of its app relies on — never their params — and to which origins', async () => {
  const project = join(dir, 'project');
  mkdirSync(join(project, 'src', 'screens'), { recursive: true });
  writeFileSync(join(project, 'motu.config.json'), '{}\n');
  writeFileSync(join(project, 'src', 'screens', 'screens.evidence.ts'),
    "export const recipes = { two: { steps: [{ fire: { action: 'add', params: { secret: '/home/someone/file.zip' } }, expect: { count: 1 } }] } };\n");
  const hub = startHub({ port: 0, registry: join(dir, 'none3.json'), logDir: join(dir, 'logs3'), snapshots, origins: ['https://lagoon.example'], apps: [{ ...app('com.example.r'), project }] });
  const port = await hub.listening;
  try {
    const ask = (origin) => fetch(`http://127.0.0.1:${port}/__hub/recipes?app=com.example.r`, { headers: origin ? { origin } : {} });
    const r = await ask('https://lagoon.example');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'https://lagoon.example');
    const body = await r.json();
    assert.deepEqual(body.recipes, [{ name: 'two', from: null, uses: [{ kind: 'state', name: 'open' }, { kind: 'action', name: 'add' }, { kind: 'fact', name: 'count' }] }]);
    assert.doesNotMatch(JSON.stringify(body), /someone/, 'a recipe\'s params stay in the project');
    assert.equal((await ask('https://elsewhere.example')).headers.get('access-control-allow-origin'), null, 'another origin is not given it');
  } finally {
    await hub.close();
  }
});

test('a page plays a recipe on its own phone: the hub reads it in the project, and answers held or why not', async () => {
  const project = join(dir, 'project-play');
  mkdirSync(join(project, 'src', 'screens'), { recursive: true });
  writeFileSync(join(project, 'motu.config.json'), '{}\n');
  writeFileSync(join(project, 'src', 'screens', 'screens.evidence.ts'),
    "export const recipes = {\n  one: { steps: [{ fire: { action: 'add' }, expect: { count: 1 } }] },\n" +
    "  wrong: { steps: [{ fire: { action: 'add' }, expect: { count: 9 } }] },\n};\n");
  const hub = startHub({ port: 0, registry: join(dir, 'none4.json'), logDir: join(dir, 'logs4'), snapshots, origins: ['https://lagoon.example'], apps: [{ ...app('com.example.p'), project }] });
  const port = await hub.listening;
  const play = (recipe, session = 'page1') => fetch(`http://127.0.0.1:${port}/__hub/play?app=com.example.p&session=${session}&recipe=${recipe}`,
    { method: 'POST', headers: { origin: 'https://lagoon.example' } });
  try {
    const none = await play('one');
    assert.equal(none.status, 404, 'no phone of this page yet');
    assert.match((await none.json()).error, /no phone of this page is running/);
    await hubStartSession(port, 'com.example.p', { session: 'page1', hold: true });
    const held = await play('one');
    assert.equal(held.headers.get('access-control-allow-origin'), 'https://lagoon.example');
    assert.deepEqual(await held.json(), { ok: true });
    // A recipe with no `from` enters as a fresh install, on the same phone: its add reads 1, and the answer
    // says which step and what it read.
    assert.deepEqual(await (await play('wrong')).json(), { ok: false, error: 'step 1: count read 1, expected 9' });
    const unknown = await play('nope');
    assert.equal(unknown.status, 404);
    assert.match((await unknown.json()).error, /no recipe "nope".*recipes: one, wrong/);
    assert.equal((await play('one', 'other')).status, 404, 'another page\'s session is not this one');
  } finally {
    await hub.close();
  }
});

test('a recipe is played on the phone as it stands: its lab is not reset first, which would be a fresh install', async () => {
  const { createLab } = await import('@motujs/lab');
  const { listen } = await import('@motujs/lab/node');
  const { playOnLab } = await import('../src/lib/recipes.mjs');
  let at = 'demo';
  const lab = createLab({ product: 'phone' }).reset(() => { at = 'fresh'; }).state('open', {}, () => {}).fact('at', 'string', () => at);
  const { port, close } = await listen(lab, { port: 0, portFile: null });
  try {
    const report = await playOnLab(port, { name: 'r', enter: { state: 'open' }, steps: [{ expect: { at: 'demo' } }] });
    assert.equal(report.exit, 0, JSON.stringify(report.flows));
  } finally { close(); lab.close(); }
});
