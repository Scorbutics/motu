// `motu lab console` — a dev console onto a product that answers the lab protocol, generated from the
// product's OWN manifest: no command exists that the product did not declare, and there is no eval.
//
//   motu lab console [<evidence>] (--spawn "<cmd>" [--tcp] | --connect <host:port>)
//
// What it adds over `lab try`: a session. Tab completes verbs, the product's states, actions and facts,
// and offers a typed params template; params are checked against the manifest before anything is
// sent; `watch` subscribes to a fact and prints each push; `expect` is judged by the same judge as
// `lab check`; `keep "<name>"` writes the session into the evidence — only when every step asserts
// something and all of it held, the rule `lagoon try --keep` follows. Not a TTY (a pipe), it reads one
// command per line, so a session can be scripted.

import { createInterface } from 'node:readline';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LabRefusal, check, show, judgeExpect, unknownMatchers, isMatcher } from '@motujs/lab';
import { color } from '../lib/util.mjs';

const VERBS = ['enter', 'fire', 'advance', 'reset', 'read', 'watch', 'unwatch', 'expect', 'show', 'keep', 'states', 'actions', 'facts', 'help', 'quit'];

const HELP = `  enter <state> [json]      put the product in a declared state (starts a new session flow)
  fire <action> [json]      a declared action (a step of the flow)
  advance <n>               n deterministic steps (needs \`advance\`)
  reset                     back to the product's start (needs \`reset\`; ends the flow)
  read [fact…]              read facts (all of them without a name)
  watch <fact> | unwatch <fact>   print each change the product pushes
  expect <fact> <json>      YOUR assertion on the last step, judged as \`lab check\` judges it
  show                      the session as a flow
  keep "<name>"             write the flow into the evidence (every step asserts, all held)
  states | actions | facts  what the product declares, with their types
  quit
  Tab completes verbs, names, and a typed params template.`;

/** A params value that type-checks, to edit rather than to type: the shape is the manifest's. */
export function template(t) {
  switch (t.kind) {
    case 'scalar': return { int: 0, number: 0, string: '', bool: false, json: null }[t.name];
    case 'optional': return null;
    case 'enum': return t.values[0];
    case 'list': return [];
    case 'record': return Object.fromEntries(Object.entries(t.fields).filter(([, f]) => f.kind !== 'optional').map(([k, f]) => [k, template(f)]));
    default: return null;
  }
}

/** Split "verb name {json…}" into its verb, name and the rest (JSON may hold spaces). */
function words(line) {
  const m = /^\s*(\S+)(?:\s+(\S+))?(?:\s+([\s\S]*\S))?\s*$/.exec(line);
  return m ? { verb: m[1], name: m[2], rest: m[3] } : { verb: '' };
}

function parseJson(text, what) {
  if (text === undefined) return {};
  try { return JSON.parse(text); } catch { throw new Error(`${what}: ${text} is not JSON`); }
}

export async function consoleCommand(argv, { opener, usage }) {
  const how = opener(argv);
  if (!how) { console.log(usage); return 2; }
  const evidence = argv._[0] ? resolve(argv._[0]) : null;
  let client;
  try {
    client = await how.open();
  } catch (e) {
    console.error(color.yellow(`? could not run: ${e.message}`));
    return 2;
  }
  const manifest = await client.describe().catch((e) => { console.error(color.yellow(`? could not run: ${e.message}`)); return null; });
  if (!manifest) { client.close(); return 2; }

  const tty = Boolean(process.stdin.isTTY);
  const out = (s = '') => console.log(s);
  const factNames = Object.keys(manifest.facts);
  let flow = null; // { enter, steps: [{ fire?|advance?, expect?, held? }] }
  let failed = false;
  const watching = new Set();

  client.onEvent((ev) => {
    if (ev.event === 'fact' && watching.has(ev.fact)) out(color.dim(`  ⟳ ${ev.fact} = ${JSON.stringify(ev.value)}${ev.at !== undefined ? `  @${ev.at}` : ''}`));
  });

  const readAll = async (names = factNames) => {
    const r = {};
    for (const f of names) r[f] = await client.read(f).catch((e) => ({ error: e.message }));
    return r;
  };
  let before = await readAll();
  const moved = (after) => {
    const lines = Object.entries(after).filter(([f, v]) => JSON.stringify(v) !== JSON.stringify(before[f]))
      .map(([f, v]) => `  ${color.yellow('~')} ${f} = ${JSON.stringify(v)}${color.dim(`  (was ${JSON.stringify(before[f])})`)}`);
    before = after;
    out(lines.length ? lines.join('\n') : color.dim('  (no fact moved)'));
  };
  const declared = (kind) => Object.entries(manifest[kind]).map(([n, d]) => `  ${n} ${color.dim(show(d.$params ?? d.$type))}`).join('\n') || color.dim('  (none)');

  out(`${color.bold(manifest.product)} · protocol ${manifest.protocol} · capabilities: ${manifest.capabilities.join(', ') || 'none'}`);
  out(color.dim(`${Object.keys(manifest.states).length} state(s), ${Object.keys(manifest.actions).length} action(s), ${factNames.length} fact(s) — "help" lists the commands${evidence ? ` · keeping into ${evidence}` : ''}`));

  async function run(line) {
    const { verb, name, rest } = words(line);
    if (!verb || verb.startsWith('#')) return true;
    switch (verb) {
      case 'help': out(HELP); return true;
      case 'quit': case 'exit': return false;
      case 'states': case 'actions': case 'facts': out(declared(verb)); return true;
      case 'enter': case 'fire': {
        const kind = verb === 'enter' ? 'states' : 'actions';
        const decl = manifest[kind][name];
        if (!decl) { out(color.red(`  no ${verb === 'enter' ? 'state' : 'action'} "${name ?? ''}" — ${Object.keys(manifest[kind]).join(', ') || 'none declared'}`)); return true; }
        const params = parseJson(rest, verb);
        // Checked HERE, before anything is sent: the same type language the product checks with.
        const errors = check(decl.$params, params, 'params');
        if (errors.length) { out(color.red(`  ${errors.join('\n  ')}`) + color.dim(`\n  ${name} takes ${show(decl.$params)}`)); return true; }
        try {
          if (verb === 'enter') await client.enter(name, params); else await client.fire(name, params);
        } catch (e) {
          if (!(e instanceof LabRefusal)) throw e;
          out(color.red(`  ✗ refused (${e.code}): ${e.message}`));
          moved(await readAll());
          return true;
        }
        if (verb === 'enter') {
          if (flow?.steps.length) out(color.dim('  (a new flow — the previous one was not kept)'));
          flow = { enter: { state: name, params }, steps: [] };
        } else if (flow) flow.steps.push({ fire: { action: name, params } });
        moved(await readAll());
        return true;
      }
      case 'advance': {
        const n = Number(name);
        if (!Number.isInteger(n) || n < 1) { out(color.red('  advance wants a positive int')); return true; }
        try { await client.advance(n); } catch (e) { if (!(e instanceof LabRefusal)) throw e; out(color.red(`  ✗ refused (${e.code}): ${e.message}`)); return true; }
        if (flow) flow.steps.push({ advance: n });
        moved(await readAll());
        return true;
      }
      case 'reset': {
        try { await client.reset(); } catch (e) { if (!(e instanceof LabRefusal)) throw e; out(color.red(`  ✗ refused (${e.code}): ${e.message}`)); return true; }
        if (flow?.steps.length) out(color.dim('  (the flow ends here — it was not kept)'));
        flow = null;
        moved(await readAll());
        return true;
      }
      case 'read': {
        const names = [name, ...(rest ? rest.split(/\s+/) : [])].filter(Boolean);
        const unknown = names.filter((n) => !manifest.facts[n]);
        if (unknown.length) { out(color.red(`  no fact ${unknown.map((u) => `"${u}"`).join(', ')} — ${factNames.join(', ')}`)); return true; }
        for (const [f, v] of Object.entries(await readAll(names.length ? names : factNames))) out(`  ${f} = ${JSON.stringify(v)}`);
        return true;
      }
      case 'watch': case 'unwatch': {
        if (!manifest.facts[name]) { out(color.red(`  no fact "${name ?? ''}" — ${factNames.join(', ')}`)); return true; }
        if (verb === 'watch') { await client.subscribe(name); watching.add(name); out(color.dim(`  watching ${name}`)); }
        else { await client.unsubscribe(name); watching.delete(name); }
        return true;
      }
      case 'expect': {
        if (!flow) { out(color.red('  enter a state first: an expectation belongs to a step of a flow')); return true; }
        const f = manifest.facts[name];
        if (!f) { out(color.red(`  no fact "${name ?? ''}" — ${factNames.join(', ')}`)); return true; }
        const expected = parseJson(rest, 'expect');
        const bad = unknownMatchers(expected);
        if (bad.length) { out(color.red(`  ${bad.join(', ')} is not a matcher`)); return true; }
        if (!isMatcher(expected)) {
          const errors = check(f.$type, expected, `expect["${name}"]`);
          if (errors.length) { out(color.red(`  ${errors.join('\n  ')}`) + color.dim(`\n  ${name} is ${show(f.$type)}`)); return true; }
        }
        // An expectation attaches to the LAST step; right after enter it is a step of its own.
        let step = flow.steps[flow.steps.length - 1];
        if (!step) flow.steps.push((step = {}));
        step.expect = { ...(step.expect ?? {}), [name]: expected };
        const { mismatches } = await judgeExpect({ readFacts: (names) => readAll(names), phases: [{ [name]: expected }], budgetMs: 2000 });
        if (mismatches.length) {
          step.failed = true;
          failed = true;
          out(color.red(`  ✗ ${name} is ${JSON.stringify(mismatches[0].actual)}, expected ${JSON.stringify(expected)}`));
        } else out(color.green(`  ✓ ${name} holds`));
        return true;
      }
      case 'show': {
        out(flow ? JSON.stringify(strip(flow), null, 2) : color.dim('  (no flow — enter a state)'));
        return true;
      }
      case 'keep': {
        const flowName = (line.match(/^\s*keep\s+"([^"]+)"/) ?? line.match(/^\s*keep\s+(.+?)\s*$/))?.[1];
        if (!flowName) { out(color.red('  keep "<name>"')); return true; }
        const why = keepRefusal(flow);
        if (why) { out(color.red(`  ✗ not kept: ${why}`)); return true; }
        if (!evidence) { out(color.yellow('  no evidence file named (`motu lab console <evidence> …`) — add it by hand:')); out(`  ${JSON.stringify(flowName)}: ${JSON.stringify(strip(flow))},`); return true; }
        const r = appendFlow(evidence, flowName, strip(flow));
        out(r.ok ? color.green(`  ✓ kept as "${flowName}" in ${evidence}`) + color.dim(' — `motu lab check` now judges it, mutation included') : color.yellow(`  ! ${r.why} — add it by hand:\n  ${r.literal}`));
        return true;
      }
      default:
        out(color.red(`  "${verb}" is not a console command — help`));
        return true;
    }
  }

  const completer = (line) => {
    const { verb, name, rest } = words(line);
    const endsSpace = /\s$/.test(line);
    // A unique completion ends with the space the next word needs.
    const done = (list) => (list.length === 1 ? [`${list[0]} `] : list);
    if (!name && !endsSpace) return [done(VERBS.filter((v) => v.startsWith(verb))), verb];
    const pool = { enter: manifest.states, fire: manifest.actions }[verb];
    const facts = ['read', 'watch', 'unwatch', 'expect'].includes(verb) ? manifest.facts : null;
    if ((pool || facts) && (!name || (!rest && !endsSpace))) {
      return [done(Object.keys(pool ?? facts).filter((n) => n.startsWith(name ?? ''))), name ?? ''];
    }
    if (pool && name && endsSpace && !rest && pool[name]) {
      return [[JSON.stringify(template(pool[name].$params))], ''];
    }
    return [[], line];
  };

  const rl = createInterface({ input: process.stdin, output: process.stdout, completer, terminal: tty, prompt: tty ? color.dim(`${manifest.product}> `) : '' });
  try {
    if (tty) rl.prompt();
    for await (const line of rl) {
      if (!tty && line.trim()) out(color.dim(`> ${line.trim()}`));
      let go;
      try { go = await run(line); } catch (e) { out(color.yellow(`  ? ${e.message}`)); go = !/closed|exited|unreachable/i.test(e.message); }
      if (!go) break;
      if (tty) rl.prompt();
    }
  } finally {
    rl.close();
    client.close();
  }
  return failed ? 1 : 0;
}

/** The flow as evidence holds it: no bookkeeping. */
function strip(flow) {
  return { enter: flow.enter, steps: flow.steps.map(({ failed, ...s }) => s) };
}

/** Why a session cannot be kept, or null. */
export function keepRefusal(flow) {
  if (!flow) return 'no flow — enter a state, act, and expect what it shows';
  if (!flow.steps.length) return 'the flow asserts nothing — `expect` what the state shows; one copied from the output agrees with itself';
  const bare = flow.steps.filter((s) => !s.expect).length;
  if (bare) return `${bare} step(s) assert nothing — follow each with an \`expect\` of what it changed`;
  if (flow.steps.some((s) => s.failed)) return 'an expectation did not hold — fix the flow or the product first';
  return null;
}

/** Insert one flow into `export const flows = { … }`; a file that does not exist yet is created. */
export function appendFlow(file, name, flow) {
  const literal = `  ${JSON.stringify(name)}: ${JSON.stringify(flow)},\n`;
  if (!existsSync(file)) {
    writeFileSync(file, `// Lab evidence: flows the product must hold (motu lab check). Kept from \`motu lab console\`.\nexport const flows = {\n${literal}};\n`);
    return { ok: true };
  }
  const text = readFileSync(file, 'utf8');
  const start = text.search(/export const flows\s*=\s*\{/);
  if (start < 0) return { ok: false, why: `no \`export const flows = {\` in ${file}`, literal };
  // The object's closing brace: depth-count from its opening one, skipping strings and comments.
  let i = text.indexOf('{', start);
  let depth = 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { const q = c; for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i) + 1; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) break;
  }
  if (depth !== 0 || i >= text.length) return { ok: false, why: `could not find where the flows object ends in ${file}`, literal };
  if (new RegExp(`(^|[\\s{,])${JSON.stringify(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`).test(text.slice(start, i)) || new RegExp(`(^|[\\s{,])'${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'\\s*:`).test(text.slice(start, i))) {
    return { ok: false, why: `a flow named "${name}" is already there`, literal };
  }
  const before = text.slice(0, i).replace(/\s*$/, '');
  const sep = before.endsWith('{') || before.endsWith(',') ? '' : ',';
  writeFileSync(file, `${before}${sep}\n${literal}${text.slice(i)}`);
  return { ok: true };
}
