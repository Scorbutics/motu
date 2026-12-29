// What an Xcode project says its iOS app target is made of: its Swift files, its resources, its Swift
// version. Reads project.pbxproj (an old-style property list) and nothing else.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export function parsePlist(text) {
  let i = 0;
  const skip = () => {
    for (;;) {
      if (/\s/.test(text[i] ?? '')) i++;
      else if (text.startsWith('//', i)) i = (text.indexOf('\n', i) + 1) || text.length;
      else if (text.startsWith('/*', i)) i = text.indexOf('*/', i) + 2;
      else return;
    }
  };
  const string = () => {
    if (text[i] !== '"') { const m = /^[^\s;,=(){}"]+/.exec(text.slice(i, i + 4096)); if (!m) throw new Error(`plist: unexpected ${JSON.stringify(text.slice(i, i + 20))}`); i += m[0].length; return m[0]; }
    let out = '';
    for (i++; text[i] !== '"'; i++) {
      if (i >= text.length) throw new Error('plist: unterminated string');
      if (text[i] !== '\\') { out += text[i]; continue; }
      i++; out += { n: '\n', t: '\t' }[text[i]] ?? text[i];
    }
    i++; return out;
  };
  const value = () => {
    skip();
    if (text[i] === '{') {
      const o = {}; i++;
      for (skip(); text[i] !== '}'; skip()) { const k = string(); skip(); i++; o[k] = value(); skip(); if (text[i] === ';') i++; }
      i++; return o;
    }
    if (text[i] === '(') {
      const a = []; i++;
      for (skip(); text[i] !== ')'; skip()) { a.push(value()); skip(); if (text[i] === ',') i++; }
      i++; return a;
    }
    return string();
  };
  return value();
}

export function walk(dir, visit) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    // A link to somewhere else in it (a package's module that another target has too) is what it leads to, once.
    if (e.isSymbolicLink()) { try { const to = realpathSync(p), s = statSync(p); if (s.isDirectory() && !(resolve(p) + '/').startsWith(to + '/') && !to.includes('/.')) { if (visit(p, true) !== false) walk(p, visit); } else if (s.isFile() && p.endsWith('.swift')) visit(p, false); } catch {} continue; }
    if (e.isDirectory()) { if (visit(p, true) !== false) walk(p, visit); } else visit(p, false);
  }
}

/** Every iOS application target of a project. */
export const appTargets = (projectDir) => targetsOf(projectDir, /product-type\.application$/);
/** The frameworks and static libraries a project builds for its apps. */
export const libraryTargets = (projectDir) => targetsOf(projectDir, /product-type\.(?:framework(?:\.static)?|library\.static)$/);

function targetsOf(projectDir, type) {
  const { objects: O } = parsePlist(readFileSync(join(projectDir, 'project.pbxproj'), 'utf8'));
  const root = dirname(projectDir);
  const project = Object.values(O).find((o) => o.isa === 'PBXProject');
  const paths = new Map();
  const place = (id, base) => {
    const o = O[id]; if (!o) return;
    const here = o.sourceTree === 'SOURCE_ROOT' ? resolve(root, o.path ?? '.') : o.sourceTree === '<group>' ? resolve(base, o.path ?? '.') : null;
    if (!here) return;
    paths.set(id, here);
    for (const c of o.children ?? []) place(c, here);
  };
  place(project.mainGroup, resolve(root, project.projectDirPath || '.'));
  const settings = (list) => Object.fromEntries((O[list]?.buildConfigurations ?? []).map((c) => [O[c].name, O[c].buildSettings ?? {}]));
  const base = settings(project.buildConfigurationList);
  return Object.values(O).filter((o) => o.isa === 'PBXNativeTarget' && type.test(o.productType ?? '')).map((t) => {
    const own = settings(t.buildConfigurationList);
    const setting = (k) => { for (const c of ['Debug', ...Object.keys(own)]) { const v = own[c]?.[k] ?? base[c]?.[k]; if (v !== undefined) return v; } };
    const phase = (isa) => t.buildPhases.map((p) => O[p]).filter((p) => p?.isa === isa).flatMap((p) => p.files ?? []).map((f) => O[f]?.fileRef).filter(Boolean)
      .flatMap((r) => (O[r]?.isa === 'PBXVariantGroup' || O[r]?.isa === 'XCVersionGroup') ? [paths.get(r), ...(O[r].children ?? []).map((c) => paths.get(c))] : [paths.get(r)]).filter(Boolean);
    const files = [...phase('PBXSourcesBuildPhase'), ...phase('PBXResourcesBuildPhase')];
    for (const g of t.fileSystemSynchronizedGroups ?? []) {
      const dir = paths.get(g); if (!dir || !existsSync(dir)) continue;
      // Files of a synchronized folder that this target leaves out.
      const out = new Set((O[g].exceptions ?? []).map((e) => O[e]).filter((e) => e?.target && O[e.target] === t).flatMap((e) => [...e.membershipExceptions ?? [],
        // Files of another platform's.
        ...Object.entries(e.platformFiltersByRelativePath ?? {}).filter(([, only]) => !only.includes('ios')).map(([p]) => p)]));
      walk(dir, (p, isDir) => { if (out.has(relative(dir, p))) return false; if (isDir && /\.(xcassets|xcdatamodeld)$/.test(p)) { files.push(p); return false; } if (!isDir) files.push(p); });
    }
    const present = [...new Set(files)].filter((p) => existsSync(p));
    return {
      name: t.name, module: (setting('PRODUCT_MODULE_NAME') ?? t.name).replace(/\$\(\w+(?::\w+)?\)/g, t.name).replace(/\W/g, '_'), sdk: setting('SDKROOT'), platforms: setting('SUPPORTED_PLATFORMS'), swift: setting('SWIFT_VERSION'),
      // What Xcode 26 gives a new project: everything that names no actor is the main one's.
      features: [...(parseFloat(setting('SWIFT_VERSION')) >= 6 ? ['IsolatedDefaultValues', 'InferSendableFromCaptures', 'GlobalActorIsolatedTypesUsability'].map((f) => `-enable-upcoming-feature ${f}`) : []), ...(setting('SWIFT_DEFAULT_ACTOR_ISOLATION') === 'MainActor' ? ['-default-isolation MainActor'] : []), ...(setting('SWIFT_APPROACHABLE_CONCURRENCY') === 'YES' ? ['InferIsolatedConformances', 'GlobalActorIsolatedTypesUsability', 'DisableOutwardActorInference', 'NonisolatedNonsendingByDefault', 'InferSendableFromCaptures'].map((f) => `-enable-upcoming-feature ${f}`) : [])],
      bareSlashRegex: setting('SWIFT_ENABLE_BARE_SLASH_REGEX') !== 'NO',
      bridging: setting('SWIFT_OBJC_BRIDGING_HEADER') ?? null, conditions: [setting('SWIFT_ACTIVE_COMPILATION_CONDITIONS') ?? ''].flat().join(' '),
      assetExtensions: setting('ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS') === 'YES',
      info: { file: setting('INFOPLIST_FILE') && resolve(root, setting('INFOPLIST_FILE').replace(/\$\((?:SRCROOT|PROJECT_DIR)\)\/?/g, '')), setting },
      swiftFiles: present.filter((p) => p.endsWith('.swift')), objc: present.filter((p) => /\.(m|mm|c|cpp)$/.test(p)),
      missing: files.length - files.filter((p) => existsSync(p)).length,
      assets: present.filter((p) => p.endsWith('.xcassets') && statSync(p).isDirectory()), models: present.filter((p) => p.endsWith('.xcdatamodeld')),
      // A property list of the app's own is one; the bundle's is made of the build settings.
      resources: present.filter((p) => !/\.(swift|m|mm|c|cpp|h|xcdatamodeld|xcdatamodel)$/.test(p) && !/(^|[\/-])Info\.plist$/.test(p)),
    };
  }).filter((t) => (/iphoneos/.test(t.platforms ?? '') || !/macosx|watchos|appletvos|xros/.test(t.sdk ?? '')));
}
