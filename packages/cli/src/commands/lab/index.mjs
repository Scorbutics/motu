// `motu lab` — drive a product that answers the LAB PROTOCOL (docs/proposals/lab-protocol.md).
//
//   motu lab describe  (--spawn "<cmd>" | --connect <host:port>) [--write <evidence>] [--json]
//   motu lab check <evidence>… (--spawn "<cmd>" | --connect <host:port> | --static) [--no-mutate] [--json]
//   motu lab try (--spawn "<cmd>" | --connect <host:port>) [step…]
//   motu lab probe --spawn "<cmd>" [--tcp] [--for <s>] [step…] [--json]
//   motu lab console [<evidence>] (--spawn "<cmd>" [--tcp] | --connect <host:port>)
//
// WHY A SEPARATE GROUP and not more `lagoon` verbs: a lagoon renders regions motu declared; a lab
// product declares ITSELF. The verdicts mean the same thing (0 holds · 1 contradicted · 2 could not
// run), but what is checked against what is different, and mixing the two would hide which one a
// green run was about.
//
// THE MANIFEST IS CACHED beside the evidence, as `<product>.manifest.generated.json` — motu's artifact,
// like `contracts.generated.ts`, refreshed on every run that reaches the product. It is what lets
// `--static` hold evidence to the product's declarations with nothing running.

import { existsSync, readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, createReadStream } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { createInterface } from 'node:readline';
import { dirname, join, resolve, basename } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LabClient, readManifest, plainManifest, checkFlows, flowList, runLabFlows, runLabFlowsBeside, formatReport, checkHealth, LabRefusal, createProbe, formatProbe, straceArgs } from '@motujs/lab';
import { spawnChannel, spawnTcpChannel, connectChannel } from '@motujs/lab/node';
import { declaredCalls, faultSweep } from '@motujs/lab/backend';
import { color } from '../../lib/util.mjs';
import { consoleCommand } from './console.mjs';
import { openCommand } from './open.mjs';

const CLI_PKG = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** What is real around the product, and whether its own addresses answer: lines for a person. */
export function worldLines(manifest) {
  const paint = { real: color.green, replaced: color.yellow, mocked: color.yellow, off: color.dim };
  const wide = Math.max(0, ...Object.keys(manifest.world ?? {}).map((n) => n.length));
  return Object.entries(manifest.world ?? {}).map(([n, w]) => `  ${n.padEnd(wide)}  ${paint[w.is](w.is.padEnd(8))}${w.note ? `  ${w.note}` : ''}${w.calls?.length ? color.dim(`  ${w.calls.join(', ')}`) : ''}`);
}
export const healthLines = (health) => health.map((e) => `  ${e.ok ? color.green('✓') : color.red('✗')} ${e.name} ${e.url}${e.ok ? '' : color.red(`  ${e.why}`)}`);

export const LAB_USAGE = `motu lab describe (--spawn "<cmd>" [--tcp [--timeout <s>]] | --connect <host:port>) [--write <evidence>] [--json]
motu lab check <evidence>… (--spawn "<cmd>" [--tcp [--timeout <s>]] | --connect <host:port> | --static) [--only <names>] [--jobs <n>] [--no-mutate] [--json]
motu lab try (--spawn "<cmd>" [--tcp [--timeout <s>]] | --connect <host:port>) [step…]
motu lab health (--spawn "<cmd>" [--tcp [--timeout <s>]] | --connect <host:port>) [--json]
motu lab probe --spawn "<cmd>" [--tcp [--timeout <s>]] [--for <s>] [step…] [--json]
motu lab console [<evidence>] (--spawn "<cmd>" [--tcp [--timeout <s>]] | --connect <host:port>)
motu lab open [<evidence>…] (--spawn "<cmd>" [--tcp [--timeout <s>]] | --connect <host:port>) [--port <n>] [--tether <slug> [--minutes 60] [--repo <r>]]

  --spawn "<cmd>"       start the product per run, protocol on its stdin/stdout (a fresh process each run)
  --spawn "<cmd>" --tcp  …protocol over TCP instead: the product owns its stdio (a game's terminal) and
                        announces its port in $MOTU_LAB_PORT_FILE (the Ruby adapter does)
  --connect host:port   a product already listening; runs reuse it, so it must declare \`reset\`
                        (used before the first run too)
  --timeout <s>         how long an answer may take (10; 60 with --tcp, the product's start included)
  --output <file>       with --tcp: add what the product prints to this file
  --only <a,b>          only the flows whose name starts with one of these
  --jobs <n>            with --spawn: n products side by side, each taking the next flow when it is done with one
  --static              check the evidence against the cached manifest only — nothing runs

  try steps (each one argument — quote it):
    enter <state> [json]     put the product in a declared state
    fire <action> [json]     a declared action
    advance <n>              n deterministic steps (needs \`advance\`)
  after each, every fact is read and what moved is shown. Assertions are yours to write in the evidence.

  console: a session on the product, from its manifest — Tab completes its states, actions, facts and
  a typed params template; watch pushed facts; expect (judged as check judges); keep "<name>" writes
  the session into <evidence> when every step asserted and all held. No eval. Piped, one command a line.

  open: the lab as a page, on this computer only: what is real around the product and what stands in for
  the rest, each stand-in's knobs beside the calls it received, every fact as it moves, and the flows of
  <evidence> to replay. --tether <slug>: also at <lagoon host>/<repo>/tethered/<slug>, a private repo's, for
  whoever holds its control link, until the minutes are over or this stops.

  health: do the product's own addresses answer (the manifest's \`endpoints\`)? 0 all do, 2 one does not.
  check asks the same before each run and after a flow that fails: a dead site is could-not-run.

  probe: the product's CHANNELS, from the system calls it makes (strace, Linux): what could reach in
  (stdin, files read, ports listened on, input) and what could witness (stdout, files written, GPU,
  audio), and what is both (connections, databases). No lab needed: without steps it runs the
  product --for <s> (default 20). With steps (it then speaks the lab, --tcp or stdio) it also says
  what each step touched. Channels, not levers: which to drive stays a decision.`;

function opener(argv) {
  // How long an answer may take. Starting a product over TCP includes its boot, so it waits longer.
  const given = argv.timeout === undefined ? undefined : Number(argv.timeout) * 1000;
  if (given !== undefined && !(given > 0)) throw new Error(`--timeout wants seconds, got "${argv.timeout}"`);
  const patience = given === undefined ? {} : { timeoutMs: given };
  if (typeof argv.spawn === 'string' && argv.tcp) {
    // A product that owns its stdio (a game's own terminal): started fresh per run, protocol over TCP
    // on the port it announces.
    const timeoutMs = given ?? 60000;
    return { restartable: true, open: async () => new LabClient(await spawnTcpChannel('sh', ['-c', `exec ${argv.spawn}`], { timeoutMs, output: argv.output && resolve(argv.output) }), { timeoutMs }) };
  }
  if (typeof argv.spawn === 'string') {
    // `exec` so the product IS the child: killing it stops the product, not a shell in front of it.
    return { restartable: true, open: () => new LabClient(spawnChannel('sh', ['-c', `exec ${argv.spawn}`]), patience) };
  }
  if (typeof argv.connect === 'string') {
    const m = argv.connect.match(/^(?:(.+):)?(\d+)$/);
    if (!m) throw new Error(`--connect wants host:port, got "${argv.connect}"`);
    return { restartable: false, open: async () => new LabClient(await connectChannel(m[1] || '127.0.0.1', Number(m[2])), patience) };
  }
  return null;
}

/**
 * A lab evidence file's flows. Node strips TypeScript itself; tsx is the fallback for what it cannot.
 *
 * `flows` may be a FUNCTION of `{ faultSweep, declaredCalls }`: evidence lives in the product's repository,
 * where `@motujs/lab` usually does not resolve, so what builds flows is handed to it.
 */
const readLabEvidence = async (file) => (await readEvidence(file)).flows;
/** With `mutate`: a file may export `mutate = false`, for flows that already vary their input or take minutes. */
async function readEvidence(file) {
  try {
    const mod = await import(`file://${file}?t=${Date.now()}`);
    if (typeof mod.flows === 'function') return { flows: mod.flows({ faultSweep, declaredCalls }), mutate: mod.mutate };
    if (mod.flows) return { flows: mod.flows, mutate: mod.mutate };
    throw new Error('exports no `flows`');
  } catch (first) {
    const res = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', `const m = await import(${JSON.stringify(`file://${file}`)}); const { faultSweep, declaredCalls } = await import('@motujs/lab/backend'); const flows = typeof m.flows === 'function' ? m.flows({ faultSweep, declaredCalls }) : m.flows; process.stdout.write(JSON.stringify(flows ? { flows, mutate: m.mutate } : null));`],
      { encoding: 'utf8', cwd: CLI_PKG },
    );
    if (res.status === 0 && res.stdout && res.stdout !== 'null') return JSON.parse(res.stdout);
    throw new Error(`could not read flows from ${file}: ${first.message}${res.stderr ? `\n${res.stderr.trim().split('\n').slice(-3).join('\n')}` : ''}`);
  }
}

const cachePath = (evidence, product) => join(dirname(evidence), `${product}.manifest.generated.json`);

function writeCache(evidence, manifest) {
  const file = cachePath(evidence, manifest.product);
  // Not the addresses: a port may change at every start, and this file is committed.
  const { endpoints, ...lasting } = plainManifest(manifest);
  const body = { $generated: 'by `motu lab` from the product\'s own `describe` — do not edit; refreshed on every run that reaches it', ...lasting };
  const text = `${JSON.stringify(body, null, 2)}\n`;
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
  return file;
}

function readCache(evidence) {
  const dir = dirname(evidence);
  const found = readdirSync(dir).filter((f) => f.endsWith('.manifest.generated.json'));
  if (found.length !== 1) return { error: found.length ? `several cached manifests beside the evidence (${found.join(', ')}) — remove the stale one` : `no cached manifest beside ${basename(evidence)} — run \`motu lab describe --write ${basename(evidence)}\` against the product once` };
  const { $generated, ...raw } = JSON.parse(readFileSync(join(dir, found[0]), 'utf8'));
  return { manifest: readManifest(raw), file: join(dir, found[0]) };
}

/**
 * `motu lab`'s own argument parsing. The CLI's shared parser gives a flag the NEXT argument as its
 * value unless that starts with `--`, so `--tcp 'enter warp {…}'` silently swallowed the step after
 * it. Here only the flags that take a value take one.
 */
const VALUED = new Set(['spawn', 'connect', 'write', 'timeout', 'for', 'port', 'tether', 'minutes', 'repo', 'remote', 'token', 'only', 'jobs', 'output']);
export function parseLabArgs(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (a.startsWith('--no-')) out[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const key = a.slice(2);
      if (VALUED.has(key)) {
        if (args[i + 1] === undefined) throw new Error(`--${key} wants a value`);
        out[key] = String(args[++i]);
      } else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

export async function labCommand(sub, rawArgs) {
  let argv;
  try {
    argv = parseLabArgs(rawArgs);
  } catch (e) {
    console.error(color.red(`✗ ${e.message}`));
    return 2;
  }
  try {
    if (sub === 'describe') return await describe(argv);
    if (sub === 'health') return await healthCommand(argv);
    if (sub === 'check') return await checkCommand(argv);
    if (sub === 'try') return await tryCommand(argv);
    if (sub === 'probe') return await probeCommand(argv);
    if (sub === 'open') return await openCommand(argv, { opener, readLabEvidence, usage: LAB_USAGE });
    if (sub === 'console') return await consoleCommand(argv, { opener, usage: LAB_USAGE, worldLines, healthLines });
  } catch (e) {
    console.error(color.red(`✗ ${e.message}`));
    return 2;
  }
  // Bare `motu lab` asks what there is: the usage, not an error. A word it does not know is one.
  if (!sub) { console.log(LAB_USAGE); return 0; }
  console.error(color.red(`unknown: motu lab ${sub}`));
  console.log(LAB_USAGE);
  return 2;
}

async function describe(argv) {
  const how = opener(argv);
  if (!how) { console.log(LAB_USAGE); return 2; }
  let client;
  try {
    client = await how.open();
    const manifest = await client.describe();
    if (typeof argv.write === 'string') console.log(color.dim(`wrote ${writeCache(resolve(argv.write), manifest)}`));
    if (argv.json) console.log(JSON.stringify(plainManifest(manifest), null, 2));
    else {
      console.log(`${color.bold(manifest.product)} · protocol ${manifest.protocol} · capabilities: ${manifest.capabilities.join(', ') || '(none)'}`);
      for (const [kind, o] of [['states', manifest.states], ['actions', manifest.actions]]) {
        console.log(color.bold(kind));
        for (const [n, d] of Object.entries(o)) console.log(`  ${n} ${JSON.stringify(d.params)}${d.note ? color.dim(`  ${d.note}`) : ''}`);
      }
      console.log(color.bold('facts'));
      for (const [n, d] of Object.entries(manifest.facts)) console.log(`  ${n}: ${JSON.stringify(d.type)}${d.push ? ' (pushed)' : ''}`);
      if (manifest.world) console.log([color.bold('world'), ...worldLines(manifest)].join('\n'));
      if (manifest.endpoints) console.log([color.bold('endpoints'), ...healthLines(await checkHealth(manifest))].join('\n'));
    }
    return 0;
  } catch (e) {
    console.error(color.red(`✗ could not describe the product: ${e.message}`));
    return e.problems ? 1 : 2;
  } finally {
    client?.close();
  }
}

async function healthCommand(argv) {
  const how = opener(argv);
  if (!how) { console.log(LAB_USAGE); return 2; }
  let client;
  try {
    client = await how.open();
    const manifest = await client.describe();
    const health = await checkHealth(manifest);
    if (argv.json) console.log(JSON.stringify(health, null, 2));
    else if (health.length) console.log(healthLines(health).join('\n'));
    else console.log(color.yellow(`? ${manifest.product} declares no \`endpoints\`: only its lab answered`));
    return health.length && health.every((e) => e.ok) ? 0 : 2;
  } catch (e) {
    console.error(color.yellow(`? could not run: ${e.message}`));
    return 2;
  } finally {
    client?.close();
  }
}

async function checkCommand(argv) {
  if (!argv._.length) { console.log(LAB_USAGE); return 2; }
  const how = argv.static ? null : opener(argv);
  if (!argv.static && !how) { console.log(LAB_USAGE); return 2; }
  const jobs = Number(argv.jobs ?? 1);
  if (!(Number.isInteger(jobs) && jobs > 0)) throw new Error(`--jobs wants a number of products, got "${argv.jobs}"`);
  if (jobs > 1 && !how?.restartable) throw new Error('--jobs starts a product per job: it needs --spawn');
  const starts = argv.only ? argv.only.split(',').filter(Boolean) : null;
  const read = [];
  for (const file of argv._.map((f) => resolve(f))) {
    const { flows, mutate } = await readEvidence(file);
    read.push({ file, mutate, flows: starts ? flowList(flows).filter((f) => starts.some((s) => f.name.startsWith(s))) : flows });
  }
  // A file --only leaves nothing of is not a check that examined nothing, unless they all are.
  const kept = starts ? read.filter((r) => r.flows.length) : read;
  if (!kept.length) throw new Error(`no flow has a name starting with ${starts.join(' or ')}`);
  const reports = [];
  const exits = [];
  for (const one of kept) {
    if (argv.static) { exits.push(staticCheck(one)); continue; }
    const report = await checkOne(one, { how, jobs, mutate: argv.mutate !== false && one.mutate !== false });
    if (kept.length > 1 && !argv.json) console.log(color.bold(basename(one.file)));
    if (!argv.json) console.log(formatReport(report));
    reports.push(report);
    exits.push(report.exit);
  }
  if (argv.json && !argv.static) console.log(JSON.stringify(reports.length > 1 ? reports : reports[0], (k, v) => (k === '$params' || k === '$type' ? undefined : v), 2));
  // Contradicted says more than could-not-run.
  return exits.includes(1) ? 1 : exits.includes(2) ? 2 : 0;
}

function staticCheck({ file, flows }) {
  const cached = readCache(file);
  if (cached.error) { console.error(color.yellow(`? ${cached.error}`)); return 2; }
  const findings = checkFlows(flows, cached.manifest);
  const count = flowList(flows).length;
  for (const f of findings) console.log(`${f.level === 'error' ? color.red('✗') : color.yellow('!')} ${f.flow}${f.step ? ` · step ${f.step}` : ''}: ${f.message}`);
  if (!count) { console.log(color.red('✗ no flows — a check that examined nothing has not passed')); return 1; }
  const errors = findings.filter((f) => f.level === 'error').length;
  console.log(`${errors ? color.red('FAIL') : color.green('PASS')} ${count} flow(s) against ${basename(cached.file)} — static only, nothing ran`);
  return errors ? 1 : 0;
}

async function checkOne({ file, flows }, { how, jobs, mutate }) {
  const list = flowList(flows);
  const lacks = (f) => (f.needs ?? []).filter((v) => !process.env[v]);
  const ready = list.filter((f) => !lacks(f).length);
  const unready = list.filter((f) => lacks(f).length).map((f) => ({ name: f.name, status: 'could-not-run', error: `it needs ${lacks(f).join(' and ')} set`, steps: [] }));
  if (list.length && !ready.length) return { exit: 2, manifest: null, static: [], flows: unready };
  const run = { open: how.open, flows: ready, mutate };
  const report = jobs > 1 ? await runLabFlowsBeside({ ...run, jobs }) : await runLabFlows({ ...run, restartable: how.restartable });
  if (report.manifest) writeCache(file, report.manifest);
  if (unready.length) { report.flows.push(...unready); report.exit ||= 2; }
  return report;
}

function parseSteps(args) {
  const json = (raw, what) => {
    if (raw === undefined || raw === '') return {};
    try { return JSON.parse(raw); } catch { throw new Error(`${what}: "${raw}" is not JSON`); }
  };
  return args.map((raw) => {
    const s = String(raw).trim();
    const m = s.match(/^(\w+)\s*(\S+)?\s*(.*)$/);
    const [, verb, name, rest] = m ?? [];
    if (verb === 'enter' && name) return { enter: { state: name, params: json(rest, 'enter') } };
    if (verb === 'fire' && name) return { fire: { action: name, params: json(rest, 'fire') } };
    if (verb === 'advance' && /^\d+$/.test(name ?? '')) return { advance: Number(name) };
    throw new Error(`a try step is "enter <state> [json]", "fire <action> [json]" or "advance <n>" — got "${s}"`);
  });
}

async function tryCommand(argv) {
  const how = opener(argv);
  if (!how) { console.log(LAB_USAGE); return 2; }
  const steps = parseSteps(argv._);
  let client;
  try {
    client = await how.open();
    const manifest = await client.describe();
    const readAll = async () => {
      const out = {};
      for (const fact of Object.keys(manifest.facts)) out[fact] = await client.read(fact).catch((e) => ({ error: e.message }));
      return out;
    };
    let before = await readAll();
    const show = (label, after) => {
      console.log(color.bold(label));
      for (const [fact, v] of Object.entries(after)) {
        const moved = JSON.stringify(v) !== JSON.stringify(before[fact]);
        console.log(`  ${moved ? color.yellow('~') : ' '} ${fact} = ${JSON.stringify(v)}${moved ? color.dim(`  (was ${JSON.stringify(before[fact])})`) : ''}`);
      }
      before = after;
    };
    show('as launched', before);
    // A refusal is shown and the run goes on: what the product holds after one — above all after an
    // `unsettled`, where it got stuck — is what exploring is for. The exit code still says it.
    let refused = false;
    for (const step of steps) {
      const label = step.enter ? `enter ${step.enter.state} ${JSON.stringify(step.enter.params)}` : step.fire ? `fire ${step.fire.action} ${JSON.stringify(step.fire.params)}` : `advance ${step.advance}`;
      try {
        if (step.enter) await client.enter(step.enter.state, step.enter.params);
        else if (step.fire) await client.fire(step.fire.action, step.fire.params);
        else await client.advance(step.advance);
      } catch (e) {
        if (!(e instanceof LabRefusal)) throw e;
        refused = true;
        show(color.red(`${label}\n  ✗ refused (${e.code}): ${e.message}`) + color.dim('\n  — the product now holds:'), await readAll());
        continue;
      }
      show(label, await readAll());
    }
    return refused ? 1 : 0;
  } catch (e) {
    console.error(color.yellow(`? could not run: ${e.message}`));
    return 2;
  } finally {
    client?.close();
  }
}

/**
 * `motu lab probe` — run the product under strace and classify what crossed its process boundary.
 * Without steps the product runs on its own for --for seconds; with steps motu drives it over the lab
 * and dates each step, so the report says what each one touched. Could not trace (no Linux, no
 * strace, ptrace refused, nothing recorded) is exit 2 — never an empty report that looks like a quiet product.
 */
async function probeCommand(argv) {
  if (typeof argv.spawn !== 'string') { console.log(LAB_USAGE); return 2; }
  const cannot = (why) => { console.error(color.yellow(`? could not run: ${why}`)); return 2; };
  if (process.platform !== 'linux') return cannot('the probe reads system calls with strace, which is Linux only');
  if (spawnSync('strace', ['-V']).status !== 0) return cannot('strace is not installed');
  const steps = parseSteps(argv._);
  const dir = mkdtempSync(join(tmpdir(), 'motu-probe-'));
  const traceFile = join(dir, 'trace');
  const args = [...straceArgs(traceFile), '--', 'sh', '-c', `exec ${argv.spawn}`];
  const windows = [];
  const log = [];
  let labPort = null;
  let labStdio = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const settleExit = (exited) => Promise.race([exited, sleep(10000)]);
  try {
    if (!steps.length) {
      const seconds = Number(argv.for ?? 20);
      const child = spawn('strace', args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      const keep = (d) => { log.push(...String(d).split('\n').filter(Boolean)); log.splice(0, Math.max(0, log.length - 40)); };
      child.stdout.on('data', () => {});
      child.stderr.on('data', keep);
      const exited = new Promise((r) => child.once('exit', (code, signal) => r(signal ?? `code ${code}`)));
      const ended = await Promise.race([exited, sleep(seconds * 1000).then(() => null)]);
      if (ended === null) {
        // Stopped so that stopping is not something the product records: a polite TERM is logged as a
        // crash by some (PSDK writes Error.log), which would put the probe in its own report. Its
        // processes are KILLed; strace, left alone, sees them go and flushes the trace.
        for (const pid of groupMembers(child.pid)) if (pid !== child.pid) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
        if (!(await settleExit(exited))) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
      } else log.push(`(the product ended on its own: ${ended})`);
    } else {
      const timeoutMs = Number(argv.timeout ?? 60) * 1000;
      const channel = argv.tcp ? await spawnTcpChannel('strace', args, { timeoutMs }) : spawnChannel('strace', args);
      labPort = channel.port ?? null;
      labStdio = !argv.tcp;
      const client = new LabClient(channel, { timeoutMs });
      try {
        await client.describe();
        for (const step of steps) {
          let label = step.enter ? `enter ${step.enter.state} ${JSON.stringify(step.enter.params)}` : step.fire ? `fire ${step.fire.action} ${JSON.stringify(step.fire.params)}` : `advance ${step.advance}`;
          const from = Date.now() / 1000;
          try {
            if (step.enter) await client.enter(step.enter.state, step.enter.params);
            else if (step.fire) await client.fire(step.fire.action, step.fire.params);
            else await client.advance(step.advance);
          } catch (e) {
            if (!(e instanceof LabRefusal)) throw e;
            label += `  ✗ refused (${e.code})`;
          }
          // What a step touches can land after its answer (a save written a frame later): a step's
          // window runs until the next one starts, the last one a second past its answer.
          if (windows.length) windows[windows.length - 1].to = from;
          windows.push({ label, from, to: Infinity });
        }
        await sleep(1000);
        windows[windows.length - 1].to = Date.now() / 1000;
      } finally {
        client.close();
        await settleExit(channel.exited);
      }
    }
    if (!existsSync(traceFile)) return cannot(`strace recorded nothing${log.length ? `:\n    ${log.slice(-6).join('\n    ')}` : ''}`);
    const probe = createProbe({ cwd: process.cwd(), home: homedir(), labPort, labStdio });
    probe.setSteps(windows);
    const rl = createInterface({ input: createReadStream(traceFile), crlfDelay: Infinity });
    for await (const l of rl) probe.line(l);
    const report = probe.report();
    if (!report.lines) return cannot(`strace traced no system call (ptrace refused?)${log.length ? `:\n    ${log.slice(-6).join('\n    ')}` : ''}`);
    if (argv.json) console.log(JSON.stringify(report, null, 2));
    else console.log(formatProbe(report, { color }));
    return 0;
  } catch (e) {
    return cannot(e.message);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The processes of a process group, read from /proc (Linux — the probe is Linux only). */
function groupMembers(pgid) {
  const out = [];
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (Number(fields[2]) === pgid) out.push(Number(d));
    } catch { /* gone */ }
  }
  return out;
}
