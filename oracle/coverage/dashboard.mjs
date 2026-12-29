#!/usr/bin/env node
// The coverage dashboard (oracle role): three numbers for the engine's recordings, against the oracle
// bundles one capture recorded on the pinned image.
//
//   node oracle/coverage/dashboard.mjs <engine-run> [--oracle <capture-run>] [--repo owner/name] [--json]
//   node oracle/coverage/dashboard.mjs --local <dir> [--oracle <capture-run>] [--json]
//
// 1. The ORACLE: a capture of ios-oracle.yml (fetch-oracle.mjs: its release oracle-<run>, else its
//    artifacts), by default the one oracle/bundle.json names; with only <engine-run>, that run's own
//    (before the capture and the score were split, one run recorded both). The ENGINE: the
//    ios-engine-<example> artifacts of <engine-run> (ios-engine.yml), or with --local the recordings
//    oracle/local.sh wrote (<dir>/ios-engine-<example>/linux-recording.jsonl). Both into
//    oracle/coverage/.runs/<run>, once. sdk-interfaces (SwiftUI's .swiftinterface files from the
//    pinned SDK, with pin.json) comes with the oracle.
// 2. Refuses a run that is not the pin: pin.json and every oracle bundle's environment must say
//    Xcode 16.4, iOS 18.5, iPhone 16 Pro.
// 3. The DENOMINATOR: every public SwiftUI symbol of those interfaces (swiftui-coverage inventory).
// 4. The CORPUS: every frame the oracle recorded of every example (ios-hello, and ios-samples:
//    OpenSwiftUI-Samples' apps and the lab probes). Each frame is scored by stage, each gating the
//    next (GOAL.md), from compare.mjs:
//      1 renders    Linux answered the same frame;
//      2 structure  the same accessibility nodes: texts in order, roles, and whether they act;
//      3 layout     every matched node's bounds and the frame's size within 0.5 pt;
//      4 pixels     at most 0.05% of pixels differ outside the text band and the symbol zone.
// 5. TAGS: each case's SwiftUI symbols, read from the source its view reaches in its module.
// 6. A symbol is COVERED when a case tagged with it passes stage 3. Usage-weighted coverage weighs
//    each symbol by its uses in open-source apps (weights.json, mine.sh).
//
// --json also lists every case with the stages it passes, for local.sh to compare two scores.
// Exits 0 with the numbers, 2 when it could not compute them (a download, the pin, a build).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const argv = process.argv.slice(2);
const repoAt = argv.indexOf('--repo');
const repo = repoAt >= 0 ? argv[repoAt + 1] : 'Scorbutics/motu';
const asJson = argv.includes('--json');
const valueOf = (flag) => (argv.indexOf(flag) >= 0 ? argv[argv.indexOf(flag) + 1] : null);
const flagged = new Set(['--repo', '--oracle', '--local'].map((f) => argv.indexOf(f) + 1).filter((i) => i > 0));
const runId = argv.find((a, i) => /^\d+$/.test(a) && !flagged.has(i));
const localDir = valueOf('--local');
const fail = (why) => { console.error(`dashboard: ${why}`); process.exit(2); };
if (!runId && !localDir) fail('usage: dashboard.mjs <engine-run> [--oracle <capture-run>] [--json] | --local <dir> [--oracle <capture-run>] [--json]');
const bundle = JSON.parse(readFileSync(join(here, '..', 'bundle.json'), 'utf8'));
const oracleRun = valueOf('--oracle') ?? (localDir || argv.includes('--bundle') ? String(bundle.run) : runId);

const PIN = { xcode: 'Xcode 16.4', system: 'iOS 18.5', device: 'iPhone 16 Pro', model: 'iPhone17,1', runtime: 'com.apple.CoreSimulator.SimRuntime.iOS-18-5' };
// The examples (../examples.json); one a capture predates is left out of its score.
const EXAMPLES = JSON.parse(readFileSync(join(here, '..', 'examples.json'), 'utf8')).examples;
// The held-out validation set (held-out.json): reported apart, never fixed by looking at it.
const HELD_OUT = new Set(JSON.parse(readFileSync(join(here, 'held-out.json'), 'utf8')).examples);
// The generated API cases (generate.mjs): one island shows each case by name; a case is tagged by its
// own view, and one in ten is held out.
const API = join(root, 'examples/ios-samples/ApiCases');
const API_CASES = existsSync(join(API, 'cases.json')) ? JSON.parse(readFileSync(join(API, 'cases.json'), 'utf8')) : {};
// The agreement corpus's ids are held out too, but scored apart (oracle/agreement/score.mjs).
const API_HELD_OUT = new Set((existsSync(join(API, 'heldout.json')) ? JSON.parse(readFileSync(join(API, 'heldout.json'), 'utf8')) : []).filter((id) => !id.startsWith('Agreement.')));
// The environment matrix (../environments.json): a frame drawn under other settings is scored apart, by
// environment, beside the same cases under the device's own.
const ENVIRONMENTS = JSON.parse(readFileSync(join(here, '..', 'environments.json'), 'utf8')).environments;
const canonical = (v) => (v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v));
const ENV_BY_SETTINGS = new Map(Object.entries(ENVIRONMENTS).map(([name, settings]) => [canonical(settings), name]));
/** The environment a frame was drawn under (its seed's `_environment`), or null for the device's own. */
const environmentOf = (key) => {
  const m = String(key).match(/^ApiCases\.ApiCase (\{.*\})$/);
  if (!m) return null;
  try {
    const settings = JSON.parse(m[1])._environment;
    return settings ? ENV_BY_SETTINGS.get(canonical(settings)) ?? `unlisted ${canonical(settings)}` : null;
  } catch { return null; }
};
// The knob matrix (../knobs.json): the device probe under knobs, scored apart, each frame verified
// only where the oracle applied every knob.
const KNOBS = JSON.parse(readFileSync(join(here, '..', 'knobs.json'), 'utf8'));
const KNOBS_BY_VALUE = new Map(Object.entries(KNOBS.knobs).map(([name, knobs]) => [canonical(knobs), name]));
/** The knobs a frame was drawn under (its seed's `_device`, by knobs.json's name), or null for the device's own. */
const knobsOf = (key) => {
  const m = String(key).match(/^[\w.]+ (\{.*\})$/);
  if (!m) return null;
  try {
    const knobs = JSON.parse(m[1])._device;
    return knobs ? KNOBS_BY_VALUE.get(canonical(knobs)) ?? `unlisted ${canonical(knobs)}` : null;
  } catch { return null; }
};
/** The API case a frame shows (its seed's name), or null. */
const apiCase = (key) => {
  const m = String(key).match(/^ApiCases\.ApiCase (\{.*\})$/);
  if (!m) return null;
  try { return JSON.parse(m[1]).name ?? null; } catch { return null; }
};
const isHeldOut = (c) => HELD_OUT.has(c.example) || API_HELD_OUT.has(apiCase(c.key));
const STAGE_LAYOUT_PT = 0.5;
const STAGE_PIXELS_PCT = 0.05;

// 1. The oracle (a capture) and the engine (a run's artifacts, or local recordings).
const runDir = join(here, '.runs', oracleRun);
try { execFileSync('node', [join(here, 'fetch-oracle.mjs'), oracleRun, '--repo', repo], { stdio: ['ignore', 'ignore', 'inherit'] }); }
catch { fail(`could not fetch the oracle of capture ${oracleRun} (${repo})`); }
// An example the capture predates is not scored against it (it is said so).
// Nor one its job recorded nothing of (it failed before the lab build): said so, as local.sh does.
for (const e of Object.keys(EXAMPLES)) {
  const lab = join(runDir, `ios-oracle-${e}`, 'ios-lab-recording.jsonl');
  if (existsSync(lab) && statSync(lab).size > 0) continue;
  console.error(existsSync(join(runDir, `ios-oracle-${e}`))
    ? `dashboard: capture ${oracleRun} recorded nothing of ${e} (its job failed?): not scored`
    : `dashboard: capture ${oracleRun} predates ${e}: not scored`);
  delete EXAMPLES[e];
}
const engineDir = localDir ?? join(here, '.runs', runId);
if (!localDir && !Object.keys(EXAMPLES).every((e) => existsSync(join(engineDir, `ios-engine-${e}`)))) {
  mkdirSync(engineDir, { recursive: true });
  for (const e of Object.keys(EXAMPLES)) {
    if (existsSync(join(engineDir, `ios-engine-${e}`))) continue;
    try { execFileSync('gh', ['run', 'download', runId, '-R', repo, '-n', `ios-engine-${e}`, '-D', join(engineDir, `ios-engine-${e}`)], { stdio: 'ignore' }); }
    catch { fail(`run ${runId} has no ios-engine-${e} artifact`); }
  }
}
const engineFile = (e) => join(engineDir, `ios-engine-${e}`, 'linux-recording.jsonl');
for (const e of Object.keys(EXAMPLES)) if (!existsSync(engineFile(e))) fail(`no engine recording at ${engineFile(e)}`);

// 2. The pin.
const pin = JSON.parse(readFileSync(join(runDir, 'sdk-interfaces', 'pin.json'), 'utf8'));
if (!String(pin.xcode).startsWith(PIN.xcode) || pin.runtime !== PIN.runtime) fail(`capture ${oracleRun} is not the pin: ${JSON.stringify(pin)}`);
const oracleFile = (e) => join(runDir, `ios-oracle-${e}`, 'ios-lab-recording.jsonl');
for (const e of Object.keys(EXAMPLES)) {
  for (const line of readFileSync(oracleFile(e), 'utf8').trim().split('\n')) {
    for (const reply of JSON.parse(line).replies ?? []) {
      const env = reply.environment;
      if (env && (env.xcode !== PIN.xcode || env.system !== PIN.system || env.model !== PIN.model)) fail(`${e}'s oracle was not recorded on the pin: ${JSON.stringify(env)}`);
    }
  }
}

// 3. The denominator.
const swiftEnv = { ...process.env, PATH: `${process.env.SWIFT_TOOLCHAIN ?? '/mnt/dev/toolchains/swift-6.3.3-RELEASE-ubuntu24.04/usr/bin'}:${process.env.PATH}` };
let tool;
try {
  execFileSync('swift', ['build', '-c', 'release', '--package-path', join(root, 'swift/linux-renderer/stubs/tool')], { env: swiftEnv, stdio: 'ignore' });
  tool = join(execFileSync('swift', ['build', '-c', 'release', '--package-path', join(root, 'swift/linux-renderer/stubs/tool'), '--show-bin-path'], { env: swiftEnv }).toString().trim(), 'swiftui-coverage');
} catch { fail('could not build swiftui-coverage'); }
const interfaces = readdirSync(join(runDir, 'sdk-interfaces')).filter((f) => f.endsWith('.swiftinterface')).map((f) => join(runDir, 'sdk-interfaces', f));
if (!interfaces.length) fail(`run ${runId} has no .swiftinterface in sdk-interfaces`);
// What swiftui-coverage answers depends only on the tool and the files it reads: an answer is kept
// under the hash of both (.runs/tool-cache), so a score whose sources did not change asks again for
// nothing (the local loop's engine fixes change no Swift source the tags read).
const cacheDir = join(here, '.runs', 'tool-cache');
const swiftFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? swiftFiles(join(dir, e.name)) : e.name.endsWith('.swift') ? [join(dir, e.name)] : []);
function cachedTool(args, files) {
  const hash = createHash('sha1').update(readFileSync(tool)).update(JSON.stringify(args));
  for (const f of files) hash.update(f).update(readFileSync(f));
  const path = join(cacheDir, `${hash.digest('hex')}.out`);
  if (existsSync(path)) return readFileSync(path);
  const out = execFileSync(tool, args, { maxBuffer: 1 << 28 });
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path, out);
  return out;
}

const inventoryPath = join(runDir, 'inventory.json');
writeFileSync(inventoryPath, cachedTool(['inventory', ...interfaces], interfaces));
const inventory = JSON.parse(readFileSync(inventoryPath, 'utf8'));
const ids = new Set(inventory.map((s) => s.id));
// Each symbol's declarations: the parameter and return types that type an implicit member (`.title`
// passed to `font(_:)` is Font's) and a modifier's base, when the tags read a case.
const signaturesPath = join(runDir, 'signatures.json');
writeFileSync(signaturesPath, cachedTool(['signatures', '--inventory', inventoryPath, ...interfaces], [inventoryPath, ...interfaces]));

// 4. The corpus, scored by stage.
const cases = [];
const environmentCases = [];
const knobCases = [];
for (const [example, { modules }] of Object.entries(EXAMPLES)) {
  const cache = process.env.MOTU_COMPARE_CACHE_DIR ? ['--cache', join(process.env.MOTU_COMPARE_CACHE_DIR, `${example}.json`)] : [];
  const out = JSON.parse(execFileSync('node', [join(root, 'oracle/compare/compare.mjs'), oracleFile(example), engineFile(example), '--json', ...cache], { maxBuffer: 1 << 28 }).toString());
  const density = 3;
  const layoutPx = STAGE_LAYOUT_PT * density;
  // The agreement corpus (oracle/agreement) is measured apart, by score.mjs: not a case here.
  const agreement = (key) => /"name":"Agreement\./.test(String(key));
  const scored = out.frames.filter((f) => !agreement(f.key)).map((f) => {
    const s1 = true;
    const s2 = s1 && f.missing.length === 0 && f.extra.length === 0 && f.roles === 0;
    const s3 = s2 && f.maxBoundsPx <= layoutPx && f.dHeight <= layoutPx && f.dWidth <= layoutPx;
    const s4 = s3 && f.pixelsOutsideText != null && f.pixelsOutsideText <= STAGE_PIXELS_PCT;
    return { example, target: f.target, key: f.key, stages: [s1, s2, s3, s4] };
  });
  // Frames only the oracle recorded did not render on Linux: they fail every stage.
  for (const key of out.oracleOnly.filter((k) => !agreement(k))) scored.push({ example, target: String(key).split(' ')[0], key, stages: [false, false, false, false] });
  // Frames under knobs: scored apart, verified or not.
  const unapplied = new Map(out.frames.filter((f) => f.unappliedKnobs).map((f) => [f.key, f.unappliedKnobs]));
  for (const c of scored) { c.knobs = knobsOf(c.key); if (c.knobs) c.unappliedKnobs = unapplied.get(c.key) ?? []; }
  knobCases.push(...scored.filter((c) => c.knobs));
  scored.splice(0, scored.length, ...scored.filter((c) => !c.knobs));
  // Frames under another environment: scored apart (coverage is the device's own settings').
  for (const c of scored) c.environment = environmentOf(c.key);
  environmentCases.push(...scored.filter((c) => c.environment));
  scored.splice(0, scored.length, ...scored.filter((c) => !c.environment));
  cases.push(...scored);
  // 5. Tags, per target, from the example's modules; an API case's from its own view.
  for (const c of scored) { const name = apiCase(c.key); if (name && API_CASES[name]) c.target = `ApiCases.${API_CASES[name]}`; }
  const targets = [...new Set(scored.map((c) => c.target))];
  const moduleArgs = Object.entries(modules).flatMap(([m, dir]) => ['--module', `${m}=${join(root, dir)}`]);
  const sources = Object.values(modules).flatMap((dir) => (existsSync(join(root, dir)) ? swiftFiles(join(root, dir)) : [])).sort();
  const tags = JSON.parse(cachedTool(['tags', '--inventory', inventoryPath, '--signatures', signaturesPath, ...moduleArgs, ...targets],
    [inventoryPath, signaturesPath, ...sources]).toString());
  // The API-case island with no case named shows none (its dispatcher names them all): it exercises nothing.
  for (const c of scored) c.symbols = c.target === 'ApiCases.ApiCase' ? [] : (tags[c.target] ?? []).filter((id) => ids.has(id));
}

// 6. Coverage.
const weights = JSON.parse(readFileSync(join(here, 'weights.json'), 'utf8'));
const covered = new Set(cases.filter((c) => c.stages[2]).flatMap((c) => c.symbols));
const exercised = new Set(cases.flatMap((c) => c.symbols));
const weightOf = (id) => weights.counts[id] ?? 0;
const totalWeight = inventory.reduce((a, s) => a + weightOf(s.id), 0);
const coveredWeight = [...covered].reduce((a, id) => a + weightOf(id), 0);
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
// Usage a rendered view cannot show (not-renderable.json: previews, app and scene lifecycle, widgets,
// Core Data, UIKit interop): reported apart, and left out of the renderable coverage, the goal's number.
const notRenderable = JSON.parse(readFileSync(join(here, 'not-renderable.json'), 'utf8')).groups
  .map((g) => ({ ...g, re: new RegExp(`^(?:${g.match.join('|')})$`) }));
const groupOf = (id) => notRenderable.find((g) => g.re.test(id))?.name ?? null;
const apart = Object.fromEntries(notRenderable.map((g) => [g.name, 0]));
for (const s of inventory) { const g = groupOf(s.id); if (g) apart[g] += weightOf(s.id); }
const apartWeight = Object.values(apart).reduce((a, b) => a + b, 0);
const renderableCovered = [...covered].filter((id) => !groupOf(id)).reduce((a, id) => a + weightOf(id), 0);
const stageNames = ['renders', 'structure', 'layout', 'pixels'];
const stages = stageNames.map((name, k) => ({ stage: k + 1, name, passed: cases.filter((c) => c.stages[k]).length, of: cases.length }));
const top = inventory.map((s) => ({ id: s.id, uses: weightOf(s.id), covered: covered.has(s.id), exercised: exercised.has(s.id) }))
  .filter((s) => s.uses > 0).sort((a, b) => b.uses - a.uses);

const result = {
  run: localDir ? `local recordings ${localDir}` : `https://github.com/${repo}/actions/runs/${runId}`,
  oracle: `https://github.com/${repo}/actions/runs/${oracleRun}`,
  pin,
  symbols: { covered: covered.size, exercised: exercised.size, total: inventory.length, pct: pct(covered.size, inventory.length) },
  usageWeighted: { pct: pct(coveredWeight, totalWeight), coveredUses: coveredWeight, totalUses: totalWeight, apps: weights.apps.length },
  renderable: { pct: pct(renderableCovered, totalWeight - apartWeight), coveredUses: renderableCovered, totalUses: totalWeight - apartWeight, apart },
  stages,
  heldOut: { examples: [...HELD_OUT, ...(API_HELD_OUT.size ? [`${API_HELD_OUT.size} API cases`] : [])], stages: stageNames.map((name, k) => {
    const held = cases.filter(isHeldOut);
    return { stage: k + 1, name, passed: held.filter((c) => c.stages[k]).length, of: held.length };
  }) },
  // Per environment: the sampled cases' stages under it, and the same cases' under the device's own.
  environments: Object.keys(ENVIRONMENTS).map((name) => {
    const under = environmentCases.filter((c) => c.environment === name);
    const names = new Set(under.map((c) => apiCase(c.key)));
    const own = cases.filter((c) => c.example === 'ios-samples' && names.has(apiCase(c.key)));
    return { name, of: under.length, stages: [0, 1, 2, 3].map((k) => under.filter((c) => c.stages[k]).length), own: [0, 1, 2, 3].map((k) => own.filter((c) => c.stages[k]).length), ownOf: own.length };
  }).filter((e) => e.of),
  // Per knob setting: the probe frame's stages where the oracle applied every knob (verified), else
  // the knobs it left unapplied: the Linux stub's answer then has nothing to be compared with.
  knobs: knobCases.map((c) => ({ name: c.knobs, verified: c.unappliedKnobs.length === 0, stages: c.stages, ...(c.unappliedKnobs.length ? { unapplied: c.unappliedKnobs } : {}) })),
  // BEHAVIOUR: the frames a tap led to (a flow's steps, a state reached by clicks), per example: what the
  // app does when used, not only how it looks when told what to show.
  behaviour: Object.keys(EXAMPLES).map((example) => {
    const tapped = cases.filter((c) => c.example === example && /"taps":\[[^\]]/.test(String(c.key)));
    return { example, heldOut: HELD_OUT.has(example), of: tapped.length, stages: [0, 1, 2, 3].map((k) => tapped.filter((c) => c.stages[k]).length) };
  }).filter((b) => b.of),
  corpus: { cases: cases.length, byExample: Object.fromEntries(Object.keys(EXAMPLES).map((e) => [e, cases.filter((c) => c.example === e).length])) },
  failing: cases.filter((c) => !c.stages[3]).map((c) => `${c.target}: fails ${stageNames[c.stages.indexOf(false)]}`),
  top100: top.slice(0, 100),
  // Every case and the stages it passes, for comparing two scores (local.sh).
  cases: [...cases, ...environmentCases].map((c) => ({ key: `${c.example} ${c.key}`, heldOut: isHeldOut(c), ...(c.environment ? { environment: c.environment } : {}), stages: c.stages })),
  // What is not covered yet, most used first: `exercised` when a case reaches it but fails stage 3.
  uncovered: top.filter((s) => !s.covered && !groupOf(s.id)).slice(0, 300),
  // Each case failing stage 3, and the uses it alone would add were it to pass.
  layoutGains: cases.filter((c) => !c.stages[2]).map((c) => ({
    case: `${c.example} ${c.key}`,
    uses: [...new Set(c.symbols)].filter((id) => !covered.has(id)).reduce((a, id) => a + weightOf(id), 0),
  })).sort((a, b) => b.uses - a.uses),
};
// No exit() after a long write: a piped stdout is written asynchronously, and exit() would cut it short.
if (asJson) console.log(JSON.stringify(result, null, 2));
else {

  console.log(`Coverage dashboard — engine: ${result.run}`);
  console.log(`  oracle: ${result.oracle}`);
  console.log(`  pin: ${pin.xcode.trim()} · ${PIN.system} · ${PIN.device} · image ${pin.image} ${pin.imageVersion}`);
  console.log(`  corpus: ${cases.length} cases (${Object.entries(result.corpus.byExample).map(([e, n]) => `${e} ${n}`).join(', ')})`);
  console.log('');
  console.log(`  API symbols covered:     ${covered.size} / ${inventory.length} (${result.symbols.pct}%)   [exercised by any case: ${exercised.size}]`);
  console.log(`  usage-weighted coverage: ${result.usageWeighted.pct}%   (${coveredWeight} of ${totalWeight} uses in ${weights.apps.length} open-source apps)`);
  console.log(`    of renderable usage:   ${result.renderable.pct}%   (${renderableCovered} of ${totalWeight - apartWeight}; apart, not renderable: ${Object.entries(apart).map(([g, n]) => `${g} ${n}`).join(', ')})`);
  console.log(`  pass rate per stage:     ${stages.map((s) => `${s.stage} ${s.name} ${s.passed}/${s.of} (${pct(s.passed, s.of)}%)`).join(' · ')}`);
  console.log(`  held out (${result.heldOut.examples.join(', ')}):${' '.repeat(Math.max(1, 8 - result.heldOut.examples.join(', ').length))}${result.heldOut.stages.map((s) => `${s.stage} ${s.name} ${s.passed}/${s.of} (${pct(s.passed, s.of)}%)`).join(' · ')}`);
  if (result.behaviour.length) {
    console.log(`  behaviour (frames a tap led to, stages 1 · 2 · 3 · 4): ${result.behaviour.map((b) => `${b.example}${b.heldOut ? ' [held out]' : ''} ${b.stages.join(' · ')} of ${b.of}`).join(' — ')}`);
  }
  if (result.knobs.length) {
    const verified = result.knobs.filter((d) => d.verified);
    console.log(`  device knobs (oracle/knobs.json): ${verified.length} of ${result.knobs.length} verified on the oracle`);
    for (const d of result.knobs) console.log(`    ${d.name.padEnd(20)} ${d.verified ? `stages ${d.stages.map((p) => (p ? '✓' : '✗')).join('')}` : `unverified (the oracle did not apply ${d.unapplied.join(', ')})`}`);
  }
  if (result.environments.length) {
    console.log(`  environments (stage 3 · 4 of the sampled cases, beside the device's own):`);
    for (const e of result.environments) console.log(`    ${e.name.padEnd(20)} ${e.stages[2]}/${e.of} · ${e.stages[3]}/${e.of}   (own ${e.own[2]}/${e.ownOf} · ${e.own[3]}/${e.ownOf})`);
  }
  if (result.failing.length) {
    console.log('');
    const shown = result.failing.filter((f) => !f.startsWith('ApiCases.'));
    for (const f of shown) console.log(`  ✗ ${f}`);
    const api = result.failing.length - shown.length;
    if (api) console.log(`  ✗ ${api} generated API cases (--json: failing)`);
  }
  console.log('');
  console.log('  Top 20 APIs by usage (✓ covered at stage 3, · exercised only, blank: no case):');
  for (const s of top.slice(0, 20)) console.log(`    ${s.covered ? '✓' : s.exercised ? '·' : ' '} ${String(s.uses).padStart(6)}  ${s.id}`);
}
