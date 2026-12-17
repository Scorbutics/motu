// `motu lab` — drive a product that answers the LAB PROTOCOL (docs/proposals/lab-protocol.md).
//
//   motu lab describe  (--spawn "<cmd>" | --connect <host:port>) [--write <evidence>] [--json]
//   motu lab check <evidence> (--spawn "<cmd>" | --connect <host:port> | --static) [--no-mutate] [--json]
//   motu lab try (--spawn "<cmd>" | --connect <host:port>) [step…]
//
// WHY A SEPARATE GROUP and not more `lagoon` verbs: a lagoon renders regions motu declared; a lab
// product declares ITSELF. The verdicts mean the same thing (0 holds · 1 contradicted · 2 could not
// run), but what is checked against what is different, and mixing the two would hide which one a
// green run was about.
//
// THE MANIFEST IS CACHED beside the evidence, as `<product>.manifest.generated.json` — motu's artifact,
// like `contracts.generated.ts`, refreshed on every run that reaches the product. It is what lets
// `--static` hold evidence to the product's declarations with nothing running.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LabClient, readManifest, plainManifest, checkFlows, flowList, runLabFlows, formatReport, LabRefusal } from '@motujs/lab';
import { spawnChannel, spawnTcpChannel, connectChannel } from '@motujs/lab/node';
import { color } from '../lib/util.mjs';

const CLI_PKG = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const LAB_USAGE = `motu lab describe (--spawn "<cmd>" | --connect <host:port>) [--write <evidence>] [--json]
motu lab check <evidence> (--spawn "<cmd>" | --connect <host:port> | --static) [--no-mutate] [--json]
motu lab try (--spawn "<cmd>" | --connect <host:port>) [step…]

  --spawn "<cmd>"       start the product per run, protocol on its stdin/stdout (a fresh process each run)
  --spawn "<cmd>" --tcp  …protocol over TCP instead: the product owns its stdio (a game's terminal) and
                        announces its port in $MOTU_LAB_PORT_FILE (the Ruby adapter does) [--timeout <s>]
  --connect host:port   a product already listening; runs reuse it, so it must declare \`reset\`
  --static              check the evidence against the cached manifest only — nothing runs

  try steps (each one argument — quote it):
    enter <state> [json]     put the product in a declared state
    fire <action> [json]     a declared action
    advance <n>              n deterministic steps (needs \`advance\`)
  after each, every fact is read and what moved is shown. Assertions are yours to write in the evidence.`;

function opener(argv) {
  if (typeof argv.spawn === 'string' && argv.tcp) {
    // A product that owns its stdio (a game's own terminal): started fresh per run, protocol over TCP
    // on the port it announces.
    const timeoutMs = Number(argv.timeout ?? 60) * 1000;
    return { restartable: true, open: async () => new LabClient(await spawnTcpChannel('sh', ['-c', `exec ${argv.spawn}`], { timeoutMs }), { timeoutMs }) };
  }
  if (typeof argv.spawn === 'string') {
    // `exec` so the product IS the child: killing it stops the product, not a shell in front of it.
    return { restartable: true, open: () => new LabClient(spawnChannel('sh', ['-c', `exec ${argv.spawn}`])) };
  }
  if (typeof argv.connect === 'string') {
    const m = argv.connect.match(/^(?:(.+):)?(\d+)$/);
    if (!m) throw new Error(`--connect wants host:port, got "${argv.connect}"`);
    return { restartable: false, open: async () => new LabClient(await connectChannel(m[1] || '127.0.0.1', Number(m[2]))) };
  }
  return null;
}

/** A lab evidence file's flows. Node strips TypeScript itself; tsx is the fallback for what it cannot. */
async function readLabEvidence(file) {
  try {
    const mod = await import(`file://${file}?t=${Date.now()}`);
    if (mod.flows) return mod.flows;
    throw new Error('exports no `flows`');
  } catch (first) {
    const res = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', `const m = await import(${JSON.stringify(`file://${file}`)}); process.stdout.write(JSON.stringify(m.flows ?? null));`],
      { encoding: 'utf8', cwd: CLI_PKG },
    );
    if (res.status === 0 && res.stdout && res.stdout !== 'null') return JSON.parse(res.stdout);
    throw new Error(`could not read flows from ${file}: ${first.message}${res.stderr ? `\n${res.stderr.trim().split('\n').slice(-3).join('\n')}` : ''}`);
  }
}

const cachePath = (evidence, product) => join(dirname(evidence), `${product}.manifest.generated.json`);

function writeCache(evidence, manifest) {
  const file = cachePath(evidence, manifest.product);
  const body = { $generated: 'by `motu lab` from the product\'s own `describe` — do not edit; refreshed on every run that reaches it', ...plainManifest(manifest) };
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
const VALUED = new Set(['spawn', 'connect', 'write', 'timeout']);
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
    if (sub === 'check') return await checkCommand(argv);
    if (sub === 'try') return await tryCommand(argv);
  } catch (e) {
    console.error(color.red(`✗ ${e.message}`));
    return 2;
  }
  console.error(color.red(`unknown: motu lab ${sub ?? ''}`));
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
        for (const [n, d] of Object.entries(o)) console.log(`  ${n} ${JSON.stringify(d.params)}`);
      }
      console.log(color.bold('facts'));
      for (const [n, d] of Object.entries(manifest.facts)) console.log(`  ${n}: ${JSON.stringify(d.type)}${d.push ? ' (pushed)' : ''}`);
    }
    return 0;
  } catch (e) {
    console.error(color.red(`✗ could not describe the product: ${e.message}`));
    return e.problems ? 1 : 2;
  } finally {
    client?.close();
  }
}

async function checkCommand(argv) {
  const evidenceArg = argv._[0];
  if (!evidenceArg) { console.log(LAB_USAGE); return 2; }
  const evidence = resolve(evidenceArg);
  const flows = await readLabEvidence(evidence);

  if (argv.static) {
    const cached = readCache(evidence);
    if (cached.error) { console.error(color.yellow(`? ${cached.error}`)); return 2; }
    const findings = checkFlows(flows, cached.manifest);
    const count = flowList(flows).length;
    for (const f of findings) console.log(`${f.level === 'error' ? color.red('✗') : color.yellow('!')} ${f.flow}${f.step ? ` · step ${f.step}` : ''}: ${f.message}`);
    if (!count) { console.log(color.red('✗ no flows — a check that examined nothing has not passed')); return 1; }
    const errors = findings.filter((f) => f.level === 'error').length;
    console.log(`${errors ? color.red('FAIL') : color.green('PASS')} ${count} flow(s) against ${basename(cached.file)} — static only, nothing ran`);
    return errors ? 1 : 0;
  }

  const how = opener(argv);
  if (!how) { console.log(LAB_USAGE); return 2; }
  const report = await runLabFlows({ open: how.open, restartable: how.restartable, flows, mutate: argv.mutate !== false });
  if (report.manifest) writeCache(evidence, report.manifest);
  if (argv.json) console.log(JSON.stringify(report, (k, v) => (k === '$params' || k === '$type' ? undefined : v), 2));
  else console.log(formatReport(report));
  return report.exit;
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
