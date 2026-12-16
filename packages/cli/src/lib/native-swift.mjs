// An iOS native island (`nativeElement({ platform: 'ios', … })`) names the app's own SwiftUI view:
// `SettleKit.BalanceList` is `struct BalanceList: View` in the module SettleKit. The static questions are
// the Android ones (native-island.mjs), asked of Swift: does every input and output the contract
// declares name a parameter of the initializer the app's callers use, and does the app compose the
// region's root with each island in its place? Read from the SOURCE the app compiles: the explicit
// initializer, or the memberwise one Swift synthesizes from the stored properties. The renderer's
// registry is generated from the same sources by SwiftSyntax (swift/Sources/MotuRegistryCore); this is
// the lighter reading a check can do without a Swift toolchain.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['node_modules', 'build', '.build', '.git', '.swiftpm', 'DerivedData', 'Tests', 'motu', '.motu', 'dist']);

/** Every Swift source of the app under [base] (not its tests, not motu's own folder). */
export function swiftFiles(base) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 12) return;
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e) || e.endsWith('.xcodeproj')) continue;
      const p = join(dir, e);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (e.endsWith('.swift') && e !== 'Package.swift') out.push(p);
    }
  };
  walk(base, 0);
  return out;
}

/** Comments and string contents blanked (same length), so brackets inside them are not counted. */
export function stripSwift(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/"(?:\\.|[^"\\\n])*"/g, (m) => `"${' '.repeat(m.length - 2)}"`);
}

const OPEN = new Set(['(', '[', '{', '<']);
const CLOSE = new Set([')', ']', '}', '>']);

/** The index of the bracket closing the one at [open]. Arrows (`->`) are not brackets. */
function closing(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '>' && src[i - 1] === '-') continue;
    if (OPEN.has(c)) depth++;
    else if (CLOSE.has(c) && --depth === 0) return i;
  }
  return -1;
}

/** [text] split on top-level commas. */
function topLevel(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '>' && text[i - 1] === '-') { cur += c; continue; }
    if (OPEN.has(c)) depth++;
    if (CLOSE.has(c)) depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/**
 * `struct Name<…>: View { … }` in [src] (already stripped): its body, and its generic parameters. An
 * `App` too: an island can be the whole app, started with `init()` as the system starts it.
 */
function structBody(src, name) {
  const m = new RegExp(`\\bstruct\\s+${name}\\b`).exec(src);
  if (!m) return null;
  let i = m.index + m[0].length;
  let generics = [];
  if (src[i] === '<') {
    const end = closing(src, i);
    generics = topLevel(src.slice(i + 1, end)).map((g) => g.split(':')[0].trim());
    i = end + 1;
  }
  const open = src.indexOf('{', i);
  const header = src.slice(i, open);
  if (!/:\s*[^{]*\b(View|App)\b/.test(header)) return null;
  return { body: src.slice(open + 1, closing(src, open)), generics };
}

/** The body with everything inside nested braces blanked: what is left is the struct's own declarations. */
function flatten(body) {
  let depth = 0;
  let out = '';
  for (const c of body) {
    if (c === '{') { depth++; out += c; continue; }
    if (c === '}') { depth--; out += c; continue; }
    out += depth > 0 && c !== '\n' ? ' ' : c;
  }
  return out;
}

/**
 * The parameters a caller of view [name] passes: [{ name, label, type, hasDefault, lambda, place }],
 * from its first explicit (non-failable) initializer, else its memberwise one. null when absent.
 * `place`: a closure returning one of the view's generic parameters (a root's `@ViewBuilder` place).
 */
export function swiftViewParams(source, name) {
  const src = stripSwift(source);
  const found = structBody(src, name);
  if (!found) return null;
  const flat = flatten(found.body);
  const isPlace = (type) => {
    const ret = type.match(/->\s*([\w.]+)\s*\)?\s*\??\s*$/)?.[1];
    return Boolean(ret && found.generics.includes(ret));
  };
  const init = /(^|[\s;])init\s*\(/m.exec(flat);
  if (init) {
    const open = init.index + init[0].length - 1;
    return topLevel(flat.slice(open + 1, closing(flat, open))).map((p) => {
      const m = p.match(/^(?:@\w+(?:\([^)]*\))?\s+)*(\w+)(?:\s+(\w+))?\s*:\s*([\s\S]+?)(\s*=\s*[\s\S]+)?$/);
      if (!m) return null;
      const label = m[1] === '_' ? null : m[1];
      const type = m[3].replace(/^(?:@\w+\s+)+/, '').trim();
      return { name: label ?? m[2] ?? m[1], label, type, hasDefault: Boolean(m[4]), lambda: type.includes('->'), place: isPlace(type) };
    }).filter(Boolean);
  }
  const params = [];
  for (const line of flat.split('\n')) {
    const m = line.match(/^\s*((?:@\w+(?:\([^)]*\))?\s+)*)((?:(?:public|internal|fileprivate|private|static|lazy|weak|nonisolated)\s+)*)(var|let)\s+(\w+)\s*:\s*([^={]+?)\s*(=\s*.+)?\s*(\{)?\s*$/);
    if (!m) continue;
    const [, attrs, mods, kind, prop, type, def, computed] = m;
    if (/\b(static|lazy)\b/.test(mods) || computed) continue;
    if ([...attrs.matchAll(/@(\w+)/g)].some((a) => a[1] !== 'ViewBuilder' && a[1] !== 'escaping')) continue; // @State, @Binding…: not an input
    if (kind === 'let' && def) continue;
    const t = type.trim();
    params.push({ name: prop, label: prop, type: t, hasDefault: Boolean(def), lambda: t.includes('->'), place: isPlace(t) });
  }
  return params;
}

/** The file declaring view [name] under [base], with its parameters. */
export function findSwiftView(base, name) {
  for (const file of swiftFiles(base)) {
    const params = swiftViewParams(readFileSync(file, 'utf8'), name);
    if (params) return { file, params };
  }
  return { file: null, params: null };
}

/** The static checks for an iOS native island (see nativeIslandChecks). */
export function swiftIslandChecks(report, native, appBase) {
  const name = native.target.split('.').pop();
  const { file, params } = findSwiftView(appBase, name);
  if (!file) {
    report.error('component', `no Swift view for ${native.target} under ${relative(process.cwd(), appBase) || '.'} — the island names a view the app does not have (\`struct ${name}: View\`, or \`: App\` for the whole app)`);
    return;
  }
  report.ok('component', `the app's own ${name} (${relative(process.cwd(), file)})`, 1);
  const byName = new Map(params.map((p) => [p.name, p]));
  const problems = [];
  for (const i of native.inputs) {
    const p = byName.get(i);
    if (!p) problems.push(`input '${i}' is not a parameter of ${name}`);
    else if (p.lambda) problems.push(`input '${i}' is a closure in ${name} — declare it as an output`);
  }
  for (const o of native.outputs) {
    const p = byName.get(o);
    if (!p) problems.push(`output '${o}' is not a parameter of ${name}`);
    else if (!p.lambda) problems.push(`output '${o}' is a value in ${name}, not a closure`);
  }
  // The renderer reports every closure it hands the view: an undeclared one is an event the region can never route.
  for (const p of params) {
    if (p.lambda && !native.outputs.includes(p.name)) problems.push(`${name}'s closure '${p.name}' is not a declared output`);
  }
  if (problems.length) for (const m of problems) report.error('props-match', m);
  else report.ok('props-match', `${native.inputs.length} input(s), ${native.outputs.length} output(s) name ${name}'s own parameters`, params.length);
}

/**
 * The arguments of a call of [name] whose name ends at [at]: `Root(a: x, b: { … }) { … } c: { … }`.
 * Labelled arguments by label; trailing closures by the place they fill — the first unlabelled one
 * fills the first closure parameter the call has not labelled (Swift's rule).
 */
function callArgs(src, at, params) {
  const args = new Map();
  let i = at;
  while (/\s/.test(src[i])) i++;
  if (src[i] === '(') {
    const end = closing(src, i);
    for (const a of topLevel(src.slice(i + 1, end))) {
      const m = a.match(/^(\w+)\s*:\s*([\s\S]*)$/);
      if (m) args.set(m[1], m[2]);
    }
    i = end + 1;
  }
  const closures = (params ?? []).filter((p) => p.lambda).map((p) => p.label ?? p.name);
  let first = true;
  for (;;) {
    let j = i;
    while (/\s/.test(src[j])) j++;
    let label = null;
    if (!first) {
      const m = /^(\w+)\s*:\s*\{/.exec(src.slice(j));
      if (!m) break;
      label = m[1];
      j += m[0].length - 1;
    }
    if (src[j] !== '{') break;
    const end = closing(src, j);
    if (end < 0) break;
    label ??= closures.find((c) => !args.has(c)) ?? null;
    if (label) args.set(label, src.slice(j, end + 1));
    first = false;
    i = end + 1;
  }
  return args;
}

/** Integration of an iOS region: the app calls its root view with each island in its place. */
export function swiftRegionIntegration(root, archipelagoText, islands, islandTargets, appBase) {
  const findings = [];
  const add = (level, check, msg) => findings.push({ level, check, msg });
  const rootName = root.split('.').pop();
  const slotsBlock = archipelagoText.match(/\bslots\s*:\s*\{([^}]*)\}/)?.[1] ?? '';
  const placeOf = new Map([...slotsBlock.matchAll(/(\w+)\s*:\s*['"]([^'"]+)['"]/g)].map((m) => [m[2], m[1]]));
  const files = swiftFiles(appBase);
  if (!files.length) {
    add('skip', 'composed', `no Swift sources under ${relative(process.cwd(), appBase) || '.'} — nothing was examined`);
    return findings;
  }
  const sources = files.map((file) => ({ file, src: stripSwift(readFileSync(file, 'utf8')) }));
  const rootParams = sources.map(({ src }) => swiftViewParams(src, rootName)).find(Boolean) ?? null;
  const calls = [];
  for (const { file, src } of sources) {
    for (const m of src.matchAll(new RegExp(`(?<!struct\\s)(?<!extension\\s)\\b${rootName}\\b(?=\\s*[({])`, 'g'))) {
      calls.push({ file, args: callArgs(src, m.index + m[0].length, rootParams) });
    }
  }
  if (!calls.length) {
    add('error', 'composed', `no call to ${rootName}(…) in the app's Swift — the region is declared and verified, but no screen of the app shows it`);
    return findings;
  }
  add('ok', 'composed', `${rootName}(…) is called in ${[...new Set(calls.map((c) => relative(process.cwd(), c.file)))].join(', ')}`);
  for (const island of islands.filter((i) => !i.planned)) {
    const place = placeOf.get(island.slot) ?? island.slot;
    const want = islandTargets.get(island.element);
    const view = want?.target?.split('.').pop() ?? null;
    const filled = calls.map((c) => c.args.get(place)).filter(Boolean);
    if (!filled.length) {
      add('error', 'placed', `${rootName}'s place '${place}' is never filled — slot '${island.slot}' (${island.element}) has no home in the app`);
      continue;
    }
    if (view && !filled.some((body) => new RegExp(`\\b${view}\\s*\\(`).test(body))) {
      add('error', 'placed', `${rootName}'s place '${place}' does not show ${view}(…) — the app shows something other than ${island.element} there`);
      continue;
    }
    add('ok', 'placed', `'${place}' holds ${view ?? island.element}`);
    // Every output the region routes to a key must be a closure the host passes, else the key never moves
    // in the app. Labelled, or as a trailing closure (which fills the first closure not labelled).
    const islandParams = view ? findSwiftView(appBase, view).params : null;
    const handed = (body, cb) => [...body.matchAll(new RegExp(`\\b${view}\\b(?=\\s*[({])`, 'g'))]
      .some((m) => callArgs(body, m.index + m[0].length, islandParams).has(cb));
    for (const out of Object.keys(island.writes ?? {})) {
      const cb = want?.outputs?.find((o) => o.event === out)?.callback;
      if (cb && !filled.some((body) => handed(body, cb))) {
        add('error', 'read', `'${place}': ${view} is not handed \`${cb}\`, so its '${out}' never reaches the host`);
      }
    }
  }
  return findings;
}
