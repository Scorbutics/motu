// A NATIVE island (`nativeElement` from @motujs/native) has no React component: its component is the app's
// own function, named by `target` — `dev.example.hello.CounterControlsKt.CounterControls` is
// `fun CounterControls(…)` in `dev/example/hello/CounterControls.kt`. The static question is the one
// `props-match` asks of a React island: does every input and output the contract declares still name a
// parameter of that function? It is read from the SOURCE — the function the app compiles — never from a
// copy of its signature kept here.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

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

/** The static checks for a native island; [appBase] is where the app's sources are searched. */
export function nativeIslandChecks(report, native, elementPath, appBase) {
  if (!native.target) {
    report.error('component', `${relative(process.cwd(), elementPath)}: a nativeElement with no \`target\``);
    return;
  }
  if (native.platform !== 'android') {
    report.skip('component', `native platform '${native.platform}': only android sources are read so far`);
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
    if (depth > 12) return;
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
