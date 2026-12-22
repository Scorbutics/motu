// A NATIVE island (`nativeElement` from @motujs/native-islands) has no React component: its component is the app's
// own function, named by `target` — `dev.example.hello.ExpenseListKt.ExpenseList` is
// `fun ExpenseList(…)` in `dev/example/hello/ExpenseList.kt`. The static question is the one
// `props-match` asks of a React island: does every input and output the contract declares still name a
// parameter of that function? It is read from the SOURCE — the function the app compiles — never from a
// copy of its signature kept here.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { swiftIslandChecks, swiftRegionIntegration } from './native-swift.mjs';

const SKIP = new Set(['node_modules', 'build', '.git', '.gradle', '.motu', 'dist', '.idea']);

/** `nativeElement({ … target: '…', contract: { input: […], output: { … } } })`, read from the island file. */
export function readNativeElement(text) {
  if (!/\bnativeElement\s*\(/.test(text)) return null;
  const target = text.match(/\btarget\s*:\s*['"]([^'"]+)['"]/)?.[1] ?? null;
  const platform = text.match(/\bplatform\s*:\s*['"]([^'"]+)['"]/)?.[1] ?? null;
  const inputBlock = text.match(/\binput\s*:\s*\[([\s\S]*?)\]\s*,?\s*\n/)?.[1] ?? '';
  const inputs = [];
  for (const m of inputBlock.matchAll(/\{\s*name\s*:\s*['"]([^'"]+)['"]|^\s*['"]([^'"]+)['"]|,\s*['"]([^'"]+)['"]/gm)) {
    inputs.push(m[1] ?? m[2] ?? m[3]);
  }
  const outputBlock = text.match(/\boutput\s*:\s*\{([^}]*)\}/)?.[1] ?? '';
  const outputs = [...outputBlock.matchAll(/(\w+)\s*:\s*['"][^'"]+['"]/g)].map((m) => m[1]);
  return { target, platform, inputs, outputs };
}

/** The Kotlin file a facade class names, searched under [base] (`src/<set>/kotlin|java/<package>/<File>.kt`). */
export function findKotlinSource(base, target) {
  const parts = target.split('.');
  const fn = parts.pop();
  const facade = parts.pop();
  if (!fn || !facade?.endsWith('Kt')) return { fn, file: null };
  const rel = join(...parts, `${facade.slice(0, -2)}.kt`);
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 6 || found.length) return;
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e)) continue;
      const p = join(dir, e);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (!st.isDirectory()) continue;
      if (e === 'kotlin' || e === 'java') {
        const candidate = join(p, rel);
        if (existsSync(candidate)) { found.push(candidate); return; }
      } else walk(p, depth + 1);
    }
  };
  walk(base, 0);
  return { fn, file: found[0] ?? null };
}

/** `fun Name(a: Int, b: (Int) -> Unit = {}, …)` → [{ name, type, hasDefault, lambda }], or null when absent. */
export function kotlinParams(source, fn) {
  const at = source.search(new RegExp(`\\bfun\\s+${fn}\\s*\\(`));
  if (at < 0) return null;
  let i = source.indexOf('(', at) + 1;
  let depth = 1;
  let cur = '';
  const raw = [];
  for (; i < source.length && depth > 0; i++) {
    const c = source[i];
    if (c === '(' || c === '{' || c === '[' || c === '<') depth++;
    if (c === ')' || c === '}' || c === ']' || (c === '>' && source[i - 1] !== '-')) depth--;
    if (depth === 0) break;
    if (c === ',' && depth === 1) { raw.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) raw.push(cur);
  return raw
    .map((p) => p.replace(/\/\/.*$/gm, '').trim())
    .filter(Boolean)
    .map((p) => {
      const m = p.match(/^(?:@\w+\s+)*(\w+)\s*:\s*([\s\S]+?)(\s*=\s*[\s\S]+)?$/);
      if (!m) return null;
      return { name: m[1], type: m[2].trim(), hasDefault: Boolean(m[3]), lambda: m[2].includes('->') };
    })
    .filter(Boolean);
}

// ── A VIEWS island: one of the app's classes, a View or a Fragment ───────────────────────────────────
//
// `com.example.inspect.TiltFragment` names a class, not a `…Kt.Fn` function. The renderer reads its API
// by reflection: INPUTS are its public setters (`setAngle(float)` is `angle`) and a Fragment's static
// factory's parameters (`newInstance(int expected)` is `expected`); OUTPUTS are the methods of the
// listener interfaces its setters take (`setOnCheckInListener(OnCheckInListener)` → `onCheckIn`). The
// same API is read here from the Java source the app compiles.

/** Whether [target] names a class of the app (a View or a Fragment) rather than a Kotlin function. */
export function isClassTarget(target) {
  const parts = (target ?? '').split('.');
  return parts.length >= 2 && !parts[parts.length - 2].endsWith('Kt') && /^[A-Z]/.test(parts[parts.length - 1]);
}

/** The source file of class [target] (`<package>/<Class>.java` or `.kt` under a `java`/`kotlin` folder). */
export function findClassSource(base, target) {
  const parts = target.split('.');
  const cls = parts.pop();
  for (const ext of ['java', 'kt']) {
    const found = findUnder(base, join(...parts, `${cls}.${ext}`));
    if (found) return { cls, file: found };
  }
  return { cls, file: null };
}

function findUnder(base, rel) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 6 || found.length) return;
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e)) continue;
      const p = join(dir, e);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (!st.isDirectory()) continue;
      if (e === 'kotlin' || e === 'java') {
        const candidate = join(p, rel);
        if (existsSync(candidate)) { found.push(candidate); return; }
      } else walk(p, depth + 1);
    }
  };
  walk(base, 0);
  return found[0] ?? null;
}

const stripJava = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/** `int a, List<String> b` → [{ type, name }], commas inside generics kept. */
function javaParams(list) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of list) {
    if (c === '<') depth++;
    if (c === '>') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((p) => p.replace(/@\w+\s*/g, '').replace(/\bfinal\s+/g, '').trim()).filter(Boolean).map((p) => {
    const m = p.match(/^([\s\S]+?)\s+(\w+)$/);
    return m ? { type: m[1].trim(), name: m[2] } : { type: p, name: p };
  });
}

/** The methods `interface Name { … }` declares, from [sources] (the class's file first). */
function interfaceMethods(sources, name) {
  for (const src of sources) {
    const at = src.search(new RegExp(`\\binterface\\s+${name}\\b[^{]*\\{`));
    if (at < 0) continue;
    let i = src.indexOf('{', at) + 1;
    let depth = 1;
    let body = '';
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '{') depth++;
      if (src[i] === '}') depth--;
      if (depth > 0) body += src[i];
    }
    // Abstract methods only: a `default` one with a body is not an output.
    return [...body.replace(/default[^;{]*\{[^}]*\}/g, '').matchAll(/(\w+)\s*\(([^)]*)\)\s*;/g)].map((m) => m[1]);
  }
  return null;
}

/**
 * The API of Java class [cls] in [source]: { inputs, outputs, listeners: [{ setter, iface, methods }] }.
 * [others] are the app's other sources, where a listener interface may be declared.
 */
export function javaClassApi(source, cls, others = []) {
  const src = stripJava(source);
  if (!new RegExp(`\\bclass\\s+${cls}\\b`).test(src)) return null;
  const all = [src, ...others.map(stripJava)];
  const inputs = [];
  const listeners = [];
  const factories = [...src.matchAll(new RegExp(`public\\s+static\\s+(?:final\\s+)?${cls}\\s+\\w+\\s*\\(([^)]*)\\)`, 'g'))]
    .map((m) => javaParams(m[1]));
  const factory = factories.sort((a, b) => b.length - a.length)[0];
  for (const p of factory ?? []) inputs.push(p.name);
  for (const m of src.matchAll(/public\s+(?:final\s+|synchronized\s+)*void\s+set(\w+)\s*\(([^)]*)\)/g)) {
    const params = javaParams(m[2]);
    if (!params.length) continue;
    const iface = params.length === 1 ? params[0].type.replace(/<.*$/, '').split('.').pop() : null;
    const methods = iface ? interfaceMethods(all, iface) : null;
    if (methods) listeners.push({ setter: `set${m[1]}`, iface, methods });
    else {
      const name = m[1][0].toLowerCase() + m[1].slice(1);
      if (!inputs.includes(name)) inputs.push(name);
    }
  }
  return { inputs, outputs: listeners.flatMap((l) => l.methods), listeners };
}

function javaFiles(base) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 32) return;
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e) || e === 'test' || e === 'androidTest') continue;
      const p = join(dir, e);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (e.endsWith('.java') || e.endsWith('.kt')) out.push(p);
    }
  };
  walk(base, 0);
  return out;
}

function classIslandChecks(report, native, appBase) {
  const { cls, file } = findClassSource(appBase, native.target);
  if (!file) {
    report.error('component', `no source for class ${native.target} under ${relative(process.cwd(), appBase) || '.'} — the island names a class the app does not have`);
    return;
  }
  if (file.endsWith('.kt')) {
    report.skip('component', `${relative(process.cwd(), file)}: a Kotlin class — only Java Views and Fragments are read so far`);
    return;
  }
  const api = javaClassApi(readFileSync(file, 'utf8'), cls, javaFiles(appBase).filter((f) => f !== file).map((f) => readFileSync(f, 'utf8')));
  if (!api) {
    report.error('component', `${relative(process.cwd(), file)} has no \`class ${cls}\``);
    return;
  }
  report.ok('component', `the app's own ${cls} (${relative(process.cwd(), file)})`, 1);
  const problems = [];
  for (const i of native.inputs) {
    if (api.outputs.includes(i)) problems.push(`input '${i}' is a listener method of ${cls} — declare it as an output`);
    else if (!api.inputs.includes(i)) problems.push(`input '${i}' is neither a setter of ${cls} nor a parameter of its factory (its inputs: ${api.inputs.join(', ') || 'none'})`);
  }
  for (const o of native.outputs) {
    if (!api.outputs.includes(o)) problems.push(`output '${o}' is not a method of a listener ${cls} takes (its outputs: ${api.outputs.join(', ') || 'none'})`);
  }
  // As for a function's callbacks: the renderer answers every listener, so an undeclared method is an
  // event the region can never route.
  for (const o of api.outputs) if (!native.outputs.includes(o)) problems.push(`${cls}'s listener method '${o}' is not a declared output`);
  if (problems.length) for (const m of problems) report.error('props-match', m);
  else report.ok('props-match', `${native.inputs.length} input(s), ${native.outputs.length} output(s) name ${cls}'s own setters and listeners`, api.inputs.length + api.outputs.length);
}

/** The static checks for a native island; [appBase] is where the app's sources are searched. */
export function nativeIslandChecks(report, native, elementPath, appBase) {
  if (!native.target) {
    report.error('component', `${relative(process.cwd(), elementPath)}: a nativeElement with no \`target\``);
    return;
  }
  if (native.platform === 'ios') {
    swiftIslandChecks(report, native, appBase);
    return;
  }
  if (native.platform !== 'android') {
    report.skip('component', `native platform '${native.platform}': only android and ios sources are read so far`);
    return;
  }
  if (isClassTarget(native.target)) {
    classIslandChecks(report, native, appBase);
    return;
  }
  const { fn, file } = findKotlinSource(appBase, native.target);
  if (!file) {
    report.error('component', `no Kotlin source for ${native.target} under ${relative(process.cwd(), appBase) || '.'} — the island names a function the app does not have`);
    return;
  }
  const params = kotlinParams(readFileSync(file, 'utf8'), fn);
  if (!params) {
    report.error('component', `${relative(process.cwd(), file)} has no \`fun ${fn}(\``);
    return;
  }
  report.ok('component', `the app's own ${fn} (${relative(process.cwd(), file)})`, 1);
  const byName = new Map(params.map((p) => [p.name, p]));
  const problems = [];
  for (const i of native.inputs) {
    const p = byName.get(i);
    if (!p) problems.push(`input '${i}' is not a parameter of ${fn}`);
    else if (p.lambda) problems.push(`input '${i}' is a callback in ${fn} — declare it as an output`);
  }
  for (const o of native.outputs) {
    const p = byName.get(o);
    if (!p) problems.push(`output '${o}' is not a parameter of ${fn}`);
    else if (!p.lambda) problems.push(`output '${o}' is a value in ${fn}, not a callback`);
  }
  // A callback the contract leaves out is one the island would call into nothing: the renderer reports
  // every lambda it was handed, so an undeclared one is an event the region can never route.
  for (const p of params) {
    if (p.lambda && !native.outputs.includes(p.name)) problems.push(`${fn}'s callback '${p.name}' is not a declared output`);
  }
  if (problems.length) for (const m of problems) report.error('props-match', m);
  else report.ok('props-match', `${native.inputs.length} input(s), ${native.outputs.length} output(s) name ${fn}'s own parameters`, params.length);
}

/** Where a native host's sources live: the folder ABOVE the motu project (the app beside motu/). */
export const nativeAppBase = (repoRoot) => dirname(repoRoot);

// ── Integration: does an Activity compose the region? ────────────────────────────────────────────────
//
// A native host has no `createRegion`: the Activity IS the composition, calling the region's root
// composable and filling each place with an island's function. So the integrate questions, asked of the
// app's Kotlin: is the root called (composed), does each declared place hold its island (placed), and
// is every output the region routes a callback the host actually passes (read)? Read from the source the
// app compiles — never from a second description of the screen.

function kotlinFiles(base) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 32) return;
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e) || e === 'test' || e === 'androidTest') continue;
      const p = join(dir, e);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (e.endsWith('.kt')) out.push(p);
    }
  };
  walk(base, 0);
  return out;
}

/** Top-level `name = value` arguments of the call starting at [open] (the index of its `(`). */
function namedArgs(src, open) {
  let depth = 0;
  let cur = '';
  const args = [];
  let i = open;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '(' || c === '{' || c === '[') { depth++; if (depth === 1) continue; }
    if (c === ')' || c === '}' || c === ']') { depth--; if (depth === 0) break; }
    if (c === ',' && depth === 1) { args.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) args.push(cur);
  // A trailing lambda (`Root(a = …) { … }`) is not a named place; named arguments are what slots map.
  return new Map(args.map((a) => a.match(/^\s*(\w+)\s*=\s*([\s\S]*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
}

const fnOf = (target) => target?.split('.').pop() ?? null;

/**
 * Findings for a region whose `root` is a nativeRoot, or null when it is not native.
 * [islandTargets] maps an island tag to { target, outputs } (read from the island files).
 */
export function nativeRegionIntegration(archipelagoText, islands, islandTargets, appBase) {
  const root = archipelagoText.match(/nativeRoot\(\s*\{[^}]*\btarget\s*:\s*['"]([^'"]+)['"]/)?.[1];
  if (!root) return null;
  if (/nativeRoot\(\s*\{[^}]*\bplatform\s*:\s*['"]ios['"]/.test(archipelagoText)) {
    return swiftRegionIntegration(root, archipelagoText, islands, islandTargets, appBase);
  }
  if (root.includes(':layout/')) return layoutRegionIntegration(root, archipelagoText, islands, islandTargets, appBase);
  const findings = [];
  const add = (level, check, msg) => findings.push({ level, check, msg });
  const rootFn = fnOf(root);
  const slotsBlock = archipelagoText.match(/\bslots\s*:\s*\{([^}]*)\}/)?.[1] ?? '';
  const placeOf = new Map([...slotsBlock.matchAll(/(\w+)\s*:\s*['"]([^'"]+)['"]/g)].map((m) => [m[2], m[1]]));

  const files = kotlinFiles(appBase);
  if (!files.length) {
    add('skip', 'composed', `no Kotlin sources under ${relative(process.cwd(), appBase) || '.'} — nothing was examined`);
    return findings;
  }
  const calls = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
    for (const m of src.matchAll(new RegExp(`(?<!fun\\s)\\b${rootFn}\\s*\\(`, 'g'))) {
      calls.push({ file: f, args: namedArgs(src, m.index + m[0].length - 1) });
    }
  }
  if (!calls.length) {
    add('error', 'composed', `no call to ${rootFn}(…) in the app's Kotlin — the region is declared and verified, but no Activity composes it`);
    return findings;
  }
  const where = [...new Set(calls.map((c) => relative(process.cwd(), c.file)))].join(', ');
  add('ok', 'composed', `${rootFn}(…) is called in ${where}`);
  for (const island of islands.filter((i) => !i.planned)) {
    const place = placeOf.get(island.slot) ?? island.slot;
    const want = islandTargets.get(island.element);
    const fn = fnOf(want?.target);
    const filled = calls.map((c) => c.args.get(place)).filter(Boolean);
    if (!filled.length) {
      add('error', 'placed', `${rootFn}'s place '${place}' is never filled — slot '${island.slot}' (${island.element}) has no home in the app`);
      continue;
    }
    if (fn && !filled.some((body) => new RegExp(`\\b${fn}\\s*\\(`).test(body))) {
      add('error', 'placed', `${rootFn}'s place '${place}' does not call ${fn}(…) — the app shows something other than ${island.element} there`);
      continue;
    }
    add('ok', 'placed', `'${place}' holds ${fn ?? island.element}`);
    // Every output the region routes to a key must be a callback the host passes — else the island
    // calls into its default and the key never moves in the app, whatever the lagoon shows.
    for (const out of Object.keys(island.writes ?? {})) {
      const cb = want?.outputs?.find((o) => o.event === out)?.callback;
      if (cb && !filled.some((body) => new RegExp(`\\b${cb}\\s*=`).test(body))) {
        add('error', 'read', `'${place}': ${fn} is not handed \`${cb}\`, so its '${out}' never reaches the host`);
      }
    }
  }
  return findings;
}

/** tag → { target, outputs: [{ callback, event }] }, from every native island file in [islandsDir]. */
export function nativeIslandTargets(islandsDir) {
  const out = new Map();
  if (!existsSync(islandsDir)) return out;
  for (const f of readdirSync(islandsDir)) {
    if (!/\.island\.tsx?$/.test(f)) continue;
    const text = readFileSync(join(islandsDir, f), 'utf8');
    const native = readNativeElement(text);
    const tag = text.match(/\btag\s*:\s*['"]([^'"]+)['"]/)?.[1];
    if (!native || !tag) continue;
    const outputBlock = text.match(/\boutput\s*:\s*\{([^}]*)\}/)?.[1] ?? '';
    const outputs = [...outputBlock.matchAll(/(\w+)\s*:\s*['"]([^'"]+)['"]/g)].map((m) => ({ callback: m[1], event: m[2] }));
    out.set(tag, { target: native.target, outputs });
  }
  return out;
}

// ── Integration of a VIEWS region: an Activity sets the layout and adds each Fragment to its place ──────
//
// The root is the app's XML layout (`com.example.inspect:layout/activity_inspection`); composing it is
// `setContentView(R.layout.activity_inspection)`, and filling a place is a fragment transaction
// `.add(R.id.site_info, SiteInfoFragment.newInstance(…))` (or `.replace`). An output the region routes to
// a key is READ when the host hands the Fragment its listener (`setOnCheckInListener(…)`).
function layoutRegionIntegration(root, archipelagoText, islands, islandTargets, appBase) {
  const findings = [];
  const add = (level, check, msg) => findings.push({ level, check, msg });
  const layout = root.split(':layout/')[1];
  const slotsBlock = archipelagoText.match(/\bslots\s*:\s*\{([^}]*)\}/)?.[1] ?? '';
  const placeOf = new Map([...slotsBlock.matchAll(/(\w+)\s*:\s*['"]([^'"]+)['"]/g)].map((m) => [m[2], m[1]]));
  const files = javaFiles(appBase);
  if (!files.length) {
    add('skip', 'composed', `no Java or Kotlin sources under ${relative(process.cwd(), appBase) || '.'} — nothing was examined`);
    return findings;
  }
  const sources = files.map((f) => ({ file: f, src: stripJava(readFileSync(f, 'utf8')) }));
  const composing = sources.filter(({ src }) => new RegExp(`setContentView\\(\\s*R\\.layout\\.${layout}\\s*\\)`).test(src));
  if (!composing.length) {
    add('error', 'composed', `no setContentView(R.layout.${layout}) in the app — the region is declared and verified, but no Activity shows it`);
    return findings;
  }
  add('ok', 'composed', `R.layout.${layout} is set by ${composing.map((c) => relative(process.cwd(), c.file)).join(', ')}`);
  for (const island of islands.filter((i) => !i.planned)) {
    const place = placeOf.get(island.slot) ?? island.slot;
    const want = islandTargets.get(island.element);
    const cls = want?.target?.split('.').pop();
    const filled = composing.flatMap(({ src }) =>
      [...src.matchAll(new RegExp(`\\.(?:add|replace)\\(\\s*R\\.id\\.${place}\\s*,([^;]*)`, 'g'))].map((m) => m[1]));
    if (!filled.length) {
      add('error', 'placed', `R.id.${place} is never filled — slot '${island.slot}' (${island.element}) has no home in the app`);
      continue;
    }
    if (cls && !filled.some((body) => new RegExp(`\\b${cls}\\b`).test(body))) {
      add('error', 'placed', `R.id.${place} is filled with something other than ${cls} — the app shows something other than ${island.element} there`);
      continue;
    }
    add('ok', 'placed', `'${place}' holds ${cls ?? island.element}`);
    const writes = Object.keys(island.writes ?? {});
    if (!writes.length || !want?.target) continue;
    const { file } = findClassSource(appBase, want.target);
    const api = file?.endsWith('.java') ? javaClassApi(readFileSync(file, 'utf8'), cls, files.filter((f) => f !== file).map((f) => readFileSync(f, 'utf8'))) : null;
    for (const out of writes) {
      const method = want.outputs.find((o) => o.event === out)?.callback;
      const listener = api?.listeners.find((l) => l.methods.includes(method));
      if (listener && !composing.some(({ src }) => src.includes(`.${listener.setter}(`))) {
        add('error', 'read', `'${place}': ${cls} is never handed a ${listener.iface} (${listener.setter}), so its '${out}' never reaches the host`);
      }
    }
  }
  return findings;
}
