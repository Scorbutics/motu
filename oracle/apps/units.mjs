// A real app as modules Linux compiles: its own files, its local packages, the packages and pods they
// import, each rewritten as sources.mjs says and given what Xcode generates for it (its Core Data classes,
// its asset catalogs' names, Bundle.module). Shared by survey.mjs and launch.mjs: what is surveyed is what
// is built.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { intentClasses } from './intents.mjs';
import { macroLibrary, macrosNamed } from './macros.mjs';
import { manifest, packageModules, sources } from './packages.mjs';
import { moduleSources, importsOf, linuxSource } from './sources.mjs';
import { appTargets, libraryTargets, walk } from './xcode.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// The frameworks motu stubs: an app's own library of the same name (the Charts pod) is what it imports.
const stubs = new Set(JSON.parse(readFileSync(join(here, '../stubs/frameworks.json'), 'utf8')).frameworks.map((f) => f.name));
export const identifier = (s) => s.replace(/\W/g, '_').replace(/^(\d)/, '_$1');

/** What every file of an app gets without asking (what Foundation, SwiftUI and UIKit bring on iOS), and the
 *  modules that go by another name on Linux. */
export const implicitImports = ['Foundation', 'FoundationNetworking', 'FoundationXML', 'CoreData', 'Observation', 'AppleAdditions', 'MotuCombine'];
export const aliases = { Combine: 'MotuCombine', os: 'MotuOS', OSLog: 'MotuOSLog', CryptoKit: 'Crypto', CoreGraphics: 'MotuCoreGraphics', QuartzCore: 'MotuQuartzCore', CoreText: 'MotuCoreText', ImageIO: 'MotuImageIO', simd: 'MotuSimd', CommonCrypto: 'MotuCommonCrypto', Accessibility: 'MotuAccessibility' };

// The colours SwiftUI and UIKit name themselves: Xcode writes no extension over them.
const systemColors = new Set(['red', 'orange', 'yellow', 'green', 'mint', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'white', 'gray', 'black', 'clear', 'primary', 'secondary', 'accentColor', 'magenta', 'darkGray', 'lightGray', 'link', 'label', 'separator', 'tintColor']);

/** The names Xcode generates for asset catalogs (GeneratedAssetSymbols.swift): their Swift source, or null. */
export function assetSymbols(catalogs, bundle, extensions) {
  const words = (n) => n.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const safe = (s) => (/^\d/.test(s) ? '_' + s : ['default', 'in', 'is', 'as', 'for', 'if', 'case', 'class', 'import', 'return', 'switch', 'where', 'repeat', 'public', 'private', 'internal', 'self', 'super', 'true', 'false', 'nil', 'var', 'let', 'func', 'enum', 'struct', 'init', 'protocol', 'extension', 'static', 'operator', 'break', 'continue', 'do', 'else', 'while', 'guard', 'defer', 'throw', 'try', 'catch'].includes(s) ? `\`${s}\`` : s);
  // `AccentColor` is `.accent`, `gitHubMark` stays, `github_mark` is `.githubMark`, `URL icon` `.urlIcon`.
  const member = (n, kind) => {
    const w = words(n); if (!w.length) return null;
    let s = w.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x.replace(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z]+$|^[A-Z]/, (h) => h.toLowerCase()))).join('');
    const cut = s.replace(kind === 'colorset' ? /Color$/ : /Image$/, ''); if (cut) s = cut;
    return safe(s);
  };
  const type = (n) => safe(words(n).map((x) => x[0].toUpperCase() + x.slice(1)).join(''));
  const tree = () => ({ names: new Map(), under: new Map() });
  const found = { colorset: tree(), imageset: tree() };
  const spaced = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'Contents.json'), 'utf8')).properties?.['provides-namespace'] === true; } catch { return false; } };
  const visit = (dir, path) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const m = /^(.+)\.(colorset|imageset)$/.exec(e.name.replace(/\.symbolset$/, '.imageset'));
    if (m) { const name = member(m[1], m[2]); if (!name) continue; let t = found[m[2]]; for (const p of path) { if (!t.under.has(type(p))) t.under.set(type(p), tree()); t = t.under.get(type(p)); } 
      // Two assets may ask for one name (`AccentColor` and `accent`): it is the one's whose own name it is.
      if (!t.names.has(name) || name === m[1]) t.names.set(name, [...path, m[1]].join('/')); }
    else if (!/\.\w+$/.test(e.name)) visit(join(dir, e.name), spaced(join(dir, e.name)) ? [...path, e.name] : path);
  } };
  for (const c of catalogs) visit(c, []);
  const write = (t, line, at = '    ') => [...[...t.names].map(([n, asset]) => line(n, asset)).filter(Boolean).map((l) => at + l), ...[...t.under].map(([n, u]) => { const inner = write(u, line, at + '    '); return inner && `${at}enum ${n} {\n${inner}\n${at}}`; }).filter(Boolean)].join('\n');
  let out = '';
  const block = (head, t, line) => { const b = write(t, line); if (b) out += `extension ${head} {\n${b}\n}\n`; };
  for (const [kind, resource] of [['colorset', 'ColorResource'], ['imageset', 'ImageResource']]) block(resource, found[kind], (n, asset) => `static let ${n} = ${resource}(name: ${JSON.stringify(asset)}, bundle: ${bundle})`);
  if (!out) return null;
  if (extensions) {
    // (At the top only: a namespaced colour is reached by its resource.)
    const top = (t) => ({ names: new Map([...t.names].filter(([n]) => !systemColors.has(n))), under: new Map() });
    for (const head of ['Color', 'ShapeStyle where Self == Color']) block(head, top(found.colorset), (n) => `static var ${n}: Color { Color(ColorResource.${n}) }`);
    block('UIColor', top(found.colorset), (n) => `static var ${n}: UIColor { UIColor(resource: ColorResource.${n}) }`);
    block('UIImage', top(found.imageset), (n) => `static var ${n}: UIImage { UIImage(resource: ImageResource.${n}) }`);
  }
  return `import Foundation\nimport SwiftUI\nimport UIKit\n\n${out}`;
}

/** Every module of the app, written into <work>/<module>: `units`, the app's own the one with `app`, in the
 *  order they are compiled. `have`: the modules there already. `codegen`: motu-coredata-codegen. `plugins`: the libraries of
 *  the macros they use, which the compiler `swiftc` loads. */
export async function appUnits(app, { appsDir, work, have, codegen, swiftc }) {
  const root = join(appsDir, app.replace('/', '__'));
  const projects = []; walk(root, (p, dir) => { if (!dir) return; if (/\/(Pods|Carthage)$/.test(p)) return false; if (p.endsWith('.xcodeproj')) { if (existsSync(join(p, 'project.pbxproj'))) projects.push(p); return false; } });
  // The largest of those that make their window in Swift: a storyboard, which is not read here, opens nothing.
  const opens = (t) => t.swiftFiles.some((f) => /@main\s+(?:@\w+\s+|(?:public|final)\s+)*(?:struct|class|enum)\s+\w+[^{]*\bApp\b|\brootViewController\s*=/.test(readFileSync(f, 'utf8')));
  const target = projects.flatMap(appTargets).map((t) => [t, opens(t)]).sort(([a, x], [b, y]) => y - x || b.swiftFiles.length - a.swiftFiles.length)[0]?.[0];
  if (!target) return { error: 'no iOS application target' };
  const rewriting = { objc: 0, osIOS: 0 };
  const copy = (files, dir, beside) => {
    mkdirSync(dir, { recursive: true });
    const texts = files.map((f, i) => { const { text, objc, osIOS } = linuxSource(readFileSync(f, 'utf8'), { beside }); if (objc) rewriting.objc++; if (osIOS) rewriting.osIOS++; return [join(dir, `${i}~${basename(f)}`), text]; });
    for (const [to, text] of moduleSources(texts)) writeFileSync(to, text);
    return texts.map(([to]) => to);
  };
  const add = (u, name, text) => { const f = join(work, u.name, name); writeFileSync(f, text); u.files.push(f); };
  // What SwiftPM and Xcode generate for a package's resources.
  const generated = (u) => {
    const symbols = assetSymbols(u.resources.filter((r) => r.endsWith('.xcassets')), 'Bundle.module', false);
    // (One that it declares for where it is no package is not there.)
    const packaged = [...(u.own ?? []), ...(u.defines ?? [])].includes('SWIFT_PACKAGE');
    const texts = u.files.map((f) => readFileSync(f, 'utf8')).map((t) => packaged ? t.replace(/^[ \t]*#if\s+!SWIFT_PACKAGE\b[^]*?^[ \t]*#(?:else|endif)\b/gm, '') : t);
    const declared = texts.some((t) => /\bstatic\s+(?:let|var)\s+module\b/.test(t));
    if (!declared && (symbols || texts.some((t) => /\bBundle\.module\b|bundle: \.module|\bBundle\s*=\s*\.module|\breturn\s+\.module\b/.test(t)))) add(u, 'Bundle~module.swift', 'import Foundation\nextension Bundle { static let module = Bundle.main }\n');
    if (symbols) add(u, 'Asset~symbols.swift', symbols);
  };

  // The app's local packages, and the package an example app is the example of: each target its manifest names, else each
  // Sources/<Module>.
  const macros = new Map();
  const units = [], cUnit = (name, c, more = {}) => ({ name, files: [], resources: [], defines: [], c, imports: new Map(c.needs.map((n) => [n, 1])), ...more });
  walk(root, (p, dir) => { if (dir) return !/\/(Pods|Carthage)$/.test(p); if (basename(p) !== 'Package.swift') return;
    const given = new Set();
    for (const t of manifest(readFileSync(p, 'utf8')).targets) { const id = identifier(t.name), s = sources(dirname(p), t); if (s.macro) macros.set(id, { ...s.macro, from: 'app' }); if (s.why || units.some((u) => u.name === id)) continue;
      if (s.c) { units.push(cUnit(id, s.c)); continue; }
      s.files.forEach((f) => given.add(f));
      const u = { name: id, files: copy(s.files, join(work, id)), resources: s.resources, own: ['SWIFT_PACKAGE', ...s.defines], features: s.features }; generated(u); units.push(u); }
    const src = join(dirname(p), 'Sources'); if (!existsSync(src)) return;
    for (const m of readdirSync(src, { withFileTypes: true })) if (m.isDirectory() && !units.some((u) => u.name === identifier(m.name))) {
      const files = [], resources = []; walk(join(src, m.name), (f, d) => { if (d) { if (f.endsWith('.xcassets')) { resources.push(f); return false; } return !f.endsWith('.docc'); } (f.endsWith('.swift') ? files : resources).push(f); });
      if (files.length && !files.some((f) => given.has(f))) { const u = { name: m.name, files: copy(files, join(work, m.name)), resources }; generated(u); units.push(u); }
    } });
  // The frameworks its project builds beside it, each a module.
  for (const l of projects.flatMap(libraryTargets)) if (l.swiftFiles.length && l.module !== identifier(target.name) && !units.some((u) => u.name === l.module)) {
    const u = { name: l.module, files: copy(l.swiftFiles, join(work, l.module)), resources: l.resources }; generated(u); units.push(u);
  }
  // (Before the sources are rewritten: an extension's overrides go into the model's class.)
  const models = [], modelsDir = join(work, 'models'); mkdirSync(modelsDir, { recursive: true });
  for (const m of target.models) { const out = join(modelsDir, `${basename(m, '.xcdatamodeld')}~CoreData.swift`); try { execFileSync(codegen, [m, out], { stdio: 'ignore' }); if (existsSync(out)) models.push(out); } catch { rewriting.modelFailed = (rewriting.modelFailed ?? 0) + 1; } }
  const main = { name: identifier(target.name), files: copy([...target.swiftFiles, ...models], join(work, identifier(target.name))), resources: target.resources, features: target.features, app: true };
  units.push(main);
  for (const d of target.resources.filter((r) => r.endsWith('.intentdefinition'))) add(main, `${basename(d, '.intentdefinition')}~Intents.swift`, intentClasses(d));
  const symbols = assetSymbols(target.assets, 'Bundle.main', target.assetExtensions); if (symbols) add(main, 'Asset~symbols.swift', symbols);

  // The packages' modules it reaches, each after what imports it.
  const third = await packageModules(root, projects, resolve(appsDir, '../packages'));
  // What a file imports where its `#if`s hold: what only the Mac's or the watch's branch imports is not missing
  // (an empty AppKit would turn that branch on).
  const there = new Set([...have, ...units.map((u) => u.name), ...third.modules.keys(), ...third.without.keys()]);
  for (const u of units) if (!u.c) u.defines = [...new Set(['DEBUG', ...(u.own ?? []), ...target.conditions.split(/\s+/).filter((c) => /^\w+$/.test(c))])];
  const imports = (u) => { const s = new Map(); for (const f of u.files) for (const m of importsOf(readFileSync(f, 'utf8'), { canImport: (m) => there.has(m), flags: new Set(u.defines) })) if (m !== u.name) s.set(m, (s.get(m) ?? 0) + 1); return s; };
  for (const u of units) u.imports ??= imports(u);
  for (let i = 0; i < units.length; i++) for (const name of units[i].imports.keys()) {
    // One in C or Objective-C, or a binary, by what stands for it here (standins/): its names, and nothing it does.
    const standin = join(here, 'standins', `${name}.swift`);
    const m = existsSync(standin) && (third.without.has(name) || third.modules.has(name) || units[i].from === 'stand-in') ? { files: [standin], from: 'stand-in' } : third.modules.get(name); if (!m || (have.has(name) && !stubs.has(name)) || units.some((u) => u.name === name)) continue;
    if (m.c) { units.push(cUnit(name, m.c, { third: m.from })); continue; }
    const u = { name, from: m.from, files: copy(m.files, join(work, name), m.beside), resources: m.resources ?? [], third: m.from, features: m.features, defines: [...new Set(['DEBUG', ...(m.from?.startsWith('pod ') ? [] : ['SWIFT_PACKAGE']), ...(m.defines ?? [])])] };
    generated(u); u.imports = imports(u); units.push(u);
  }
  // The compiler's own, by a feature it turns on.
  for (const u of units) { if (u.imports.has('Builtin')) u.features = [...new Set([...(u.features ?? []), '-enable-experimental-feature BuiltinModule'])]; u.imports.delete('Builtin'); u.imports.delete('SwiftShims');
    // One with a name of the standard library's own (swift-atomics' `AtomicRepresentation`): the other's members are not its files' to see, which import no such module.
    if (u.third && u.files.some((f) => /\bassociatedtype\s+AtomicRepresentation\b/.test(readFileSync(f, 'utf8')))) u.features = [...new Set([...(u.features ?? []), '-enable-upcoming-feature MemberImportVisibility'])]; }

  // Imported modules first.
  const order = []; const visit = (u, seen = new Set()) => { if (order.includes(u) || seen.has(u)) return; seen.add(u); for (const m of u.imports.keys()) { const d = units.find((x) => x.name === m && x !== u); if (d) visit(d, seen); } if (!order.includes(u)) order.push(u); };
  visit(main);
  const names = new Set(order.map((u) => u.name)), missing = {};
  for (const u of order) for (const [m, n] of u.imports) if (!have.has(m) && !names.has(m)) { (missing[m] ??= { files: 0, why: third.without.get(m) }).files += n; if (!u.third) missing[m].app = true; }
  // The macros they are written with.
  for (const [id, m] of third.macros) if (!macros.has(id)) macros.set(id, m);
  const plugins = [], named = new Set(order.filter((u) => !u.c).flatMap((u) => u.files.flatMap((f) => macrosNamed(readFileSync(f, 'utf8')))));
  for (const name of named) if (macros.has(name)) {
    const { library, why } = await macroLibrary(name, macros.get(name), { swiftc, cache: resolve(appsDir, '../macros'), modules: new Map([...units.filter((u) => !u.third && !u.app && !u.c).map((u) => [u.name, { files: u.files }]), ...third.modules]) });
    if (library) plugins.push(library); else missing[name] = { files: 1, why: `a macro: ${why}` };
  }
  return { target, units: order, missing, rewriting, plugins };
}

/** The module map a C target is imported by: its own, else one that takes every header of its include folder (SwiftPM's). */
export function moduleMap(u, dir) {
  const { include } = u.c, own = join(include, 'module.modulemap'); if (existsSync(own)) return own;
  const named = join(include, `${u.name}.h`); mkdirSync(dir, { recursive: true });
  const to = join(dir, `${u.name}.modulemap`); writeFileSync(to, `module ${u.name} {\n    umbrella ${existsSync(named) ? 'header ' : ''}${JSON.stringify(existsSync(named) ? named : include)}\n    export *\n}\n`);
  return to;
}
