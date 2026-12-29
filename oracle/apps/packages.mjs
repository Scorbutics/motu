// The third-party modules an app imports, as Swift sources: its Swift packages at the versions the app
// asks for (Package.resolved, else the project's requirement), theirs in turn, and the pods it carries.
//
// NOTHING OF A PACKAGE IS RUN: its manifest is read as text (names, paths, defines, dependencies), never
// built or evaluated. What a manifest computes is not seen. A module with C or Objective-C sources, or a
// binary one, is not given: `without` says why. Clones are kept in <cache>, one per package and revision.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parsePlist, walk } from './xcode.mjs';

const git = (...a) => new Promise((done, fail) => execFile('git', a, { timeout: 120000, maxBuffer: 1 << 26, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' } }, (e, out) => (e ? fail(new Error(String(e.message).split('\n').slice(0, 2).join(' '))) : done(out))));
const normal = (url) => url.replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '').replace(/\/$/, '');
const key = (url) => normal(url).toLowerCase();
const parts = (v) => v.replace(/^v/, '').split(/[.+-]/).slice(0, 3).map(Number);
const compare = (a, b) => { const [x, y] = [parts(a), parts(b)]; for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };

/** The text between the bracket at `at` and its match. */
function inside(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '"') { for (i++; text[i] !== '"' && i < text.length; i++) if (text[i] === '\\') i++; continue; }
    if ('([{'.includes(text[i])) depth++;
    if (')]}'.includes(text[i]) && --depth === 0) return text.slice(at + 1, i);
  }
  return text.slice(at + 1);
}

/** What Swift 6's mode has always on and lets code be written that Swift 5's refuses: everything is compiled in Swift 5's
 *  here, with these. */
export const swift6Features = ['IsolatedDefaultValues', 'InferSendableFromCaptures', 'GlobalActorIsolatedTypesUsability'].map((f) => `-enable-upcoming-feature ${f}`);

/** What a manifest says, read as text. */
export function manifest(source) {
  let text = source.replace(/^\s*\/\/.*$/gm, '').replace(/([^:"])\/\/.*$/gm, '$1');
  // What it keeps for an environment's variable, set where the package is worked on, nobody who uses it has.
  for (let m; (m = /^[ \t]*if\b[^{\n]*\benvironment\[[^{\n]*[!=]=[^{\n]*\{/m.exec(text)) && !/!=/.test(m[0]);) text = text.slice(0, m.index) + text.slice(m.index + m[0].length + inside(text, m.index + m[0].length - 1).length + 1).replace(/^\s*else\s*\{/, 'do {');
  const calls = (name) => [...text.matchAll(new RegExp(`\\.${name}\\s*\\(`, 'g'))].map((m) => inside(text, m.index + m[0].length - 1));
  const string = (body, label) => new RegExp(`\\b${label}:\\s*"([^"]+)"`).exec(body)?.[1];
  const list = (body, label) => { const m = new RegExp(`\\b${label}:\\s*\\[`).exec(body); return m ? [...inside(body, m.index + m[0].length - 1).matchAll(/"([^"]+)"/g)].map((x) => x[1]) : null; };
  // The targets one depends on, by name or by product.
  const targetNames = (body) => { const m = /\bdependencies:\s*\[/.exec(body); return m ? [...inside(body, m.index + m[0].length - 1).matchAll(/(?:^|[\s,[(])(?:\.(?:product|target|byName)\s*\(\s*name:\s*)?"([^"]+)"/g)].map((x) => x[1].replace(/\W/g, '_')) : []; };
  // A target's own settings, or those its manifest gives them all by a name.
  const settings = (body) => /\bswiftSettings:\s*(?!\[)/.test(body) ? text : body;
  const defines = (s) => [...new Set([...s.matchAll(/\.define\(\s*"(\w+)"/g)].map((m) => m[1]))];
// (The upcoming ones only refuse more, but for the regex literals.)
  // A package of Swift 6's tools is in Swift 6's mode, where `/…/` is a regular expression, unless it asks for an older one.
  const swift6 = (s) => parseFloat(/swift-tools-version:\s*([\d.]+)/.exec(s)?.[1]) >= 6 && !/swiftLanguage(?:Mode|Version)s?\b[^\n]*(?:\.v[45]|"[45])/.test(s);
  const features = (s) => [...new Set([...s.matchAll(/\.enable(?:Experimental|Upcoming)Feature\(\s*"(\w+)"/g)].filter((m) => /Exp/.test(m[0]) || m[1] === 'BareSlashRegexLiterals').map((m) => `-enable-${/Exp/.test(m[0]) ? 'experimental' : 'upcoming'}-feature ${m[1]}`))];
  const targets = [...calls('target').map((b) => ({ body: b })), ...calls('binaryTarget').map((b) => ({ body: b, binary: true })), ...calls('macro').map((b) => ({ body: b, macro: true })), ...calls('systemLibrary').map((b) => ({ body: b, system: true }))]
    // `.target(name: "X")` is also how a target names a dependency: the fuller of the two is kept.
    .sort((a, b) => a.body.length - b.body.length)
    .map(({ body, binary, macro, system }) => ({ system, name: string(body, 'name'), path: string(body, 'path'), exclude: list(body, 'exclude') ?? [], sources: list(body, 'sources'), defines: defines(settings(body)), features: [...features(text), ...(/\.defaultIsolation\(\s*MainActor/.test(settings(body)) ? ['-default-isolation MainActor'] : []), ...(swift6(text) ? ['-enable-bare-slash-regex', ...swift6Features] : [])], binary, macro, include: string(body, 'publicHeadersPath'), needs: targetNames(body), search: [...body.matchAll(/\.headerSearchPath\(\s*"([^"]+)"/g)].map((m) => m[1]) }))
    .filter((t) => t.name);
  const packages = calls('package').map((b) => ({ url: string(b, 'url'), from: /(?:from:|upToNextMajor\(from:)\s*"([^"]+)"/.exec(b)?.[1], minor: /upToNextMinor\(from:\s*"([^"]+)"/.exec(b)?.[1], exact: /(?:exact:|\.exact\()\s*"([^"]+)"/.exec(b)?.[1], branch: /(?:branch:|\.branch\()\s*"([^"]+)"/.exec(b)?.[1], revision: /(?:revision:|\.revision\()\s*"([^"]+)"/.exec(b)?.[1], range: /"([\d.]+)"\s*\.\.[.<]/.exec(b)?.[1] })).filter((p) => p.url);
  return { targets: [...new Map(targets.map((t) => [t.name, t])).values()], packages };
}

async function revision(url, need) {
  if (need.revision) return need.revision;
  if (need.branch) return (await git('ls-remote', url, `refs/heads/${need.branch}`)).split(/\s/)[0];
  const tags = new Map();
  for (const l of (await git('ls-remote', '--tags', url)).split('\n')) { const m = /^(\w+)\s+refs\/tags\/(v?\d+(?:\.\d+){1,2})(\^\{\})?$/.exec(l); if (m && (m[3] || !tags.has(m[2]))) tags.set(m[2], m[1]); }
  const low = need.exact ?? need.minor ?? need.from ?? need.range;
  const fits = [...tags.keys()].filter((v) => !low || (need.exact ? compare(v, low) === 0 : compare(v, low) >= 0 && parts(v)[0] === parts(low)[0] && (!need.minor || parts(v)[1] === parts(low)[1]))).sort(compare);
  if (!fits.length) throw new Error(`no version of ${url} fits ${JSON.stringify(need)}`);
  return tags.get(fits.at(-1));
}

const clones = new Map();
function clone(url, rev, cache) {
  const dir = join(cache, `${normal(url).split('/').slice(-2).join('__')}@${rev.slice(0, 12)}`);
  if (!clones.has(dir)) clones.set(dir, (async () => {
    if (existsSync(join(dir, '.git/FETCH_HEAD'))) return dir;
    await git('init', '-q', dir); await git('-C', dir, 'remote', 'add', 'origin', normal(url)).catch(() => {});
    await git('-C', dir, '-c', 'core.hooksPath=/dev/null', 'fetch', '-q', '--depth', '1', 'origin', rev);
    await git('-C', dir, '-c', 'core.hooksPath=/dev/null', 'checkout', '-q', 'FETCH_HEAD');
    return dir;
  })());
  return clones.get(dir);
}

/** (RevenueCat has a class of the name in a file of the name.) */
const isManifest = (p) => /^Package(?:@swift-[\d.]+)?\.swift$/.test(basename(p)) && /^\s*\/\/\s*swift-tools-version/m.test(readFileSync(p, 'utf8').slice(0, 2000));

/** The Swift files of a target (or its C ones: `c`), and why it cannot be given when it cannot. */
export function sources(dir, t) {
  if (t.binary) return { why: 'a binary' };
  const base = [t.path, `Sources/${t.name}`, `Source/${t.name}`, `src/${t.name}`].filter((p) => p !== undefined).map((p) => join(dir, p)).find((p) => existsSync(p));
  if (!base) return { why: 'no sources where its manifest says' };
  // A library of the system's, by its headers.
  if (t.system) return existsSync(join(base, 'module.modulemap')) ? { files: [], c: { system: true, base, include: base, files: [], exclude: [], needs: [], search: [] }, resources: [], defines: [] } : { why: 'a library of the system' };
  const out = t.exclude.map((p) => join(base, p)); const only = t.sources?.map((p) => join(base, p));
  const under = (p, l) => l.some((x) => p === x || p.startsWith(x.replace(/\/$/, '') + '/'));
  const files = [], other = [], resources = [];
  walk(base, (p, isDir) => { if (under(p, out)) return false; if (isDir) { if (p.endsWith('.xcassets')) { resources.push(p); return false; } return !/\.docc$/.test(p); } if (only && !under(p, only)) return; if (p.endsWith('.swift') && !isManifest(p)) files.push(p); else if (/\.(m|mm|c|cc|cpp)$/.test(p)) other.push(p); else if (!/\.(h|modulemap|md|swift)$/.test(p)) resources.push(p); });
  if (!files.length) {
    // Plain C is built here as anywhere: its headers are what is imported.
    const include = join(base, t.include ?? 'include');
    if (existsSync(include) && !other.some((f) => /\.(m|mm|cc|cpp)$/.test(f)) && plainC(include)) return { files: [], c: { base, include, files: other, exclude: t.exclude, needs: t.needs, search: t.search }, resources: [], defines: t.defines };
    return { why: other.length ? 'C or Objective-C' : 'no Swift sources' };
  }
  if (t.macro) return { why: 'a macro', macro: { files } };
  return { files, resources, defines: t.defines, features: t.features };
}

/** No Objective-C, no C++ and nothing of Apple's in its headers. */
function plainC(include) {
  let plain = true; walk(include, (p, isDir) => { if (!isDir && p.endsWith('.h') && /^\s*(?:@interface|@protocol|@class|#\s*import\b|#\s*include\s*<(?:Foundation|UIKit|objc|os|mach|TargetConditionals)\b)/m.test(readFileSync(p, 'latin1').replace(/#\s*if(?:def)?[^\n]*(?:__APPLE__|__OBJC__)[\s\S]*?#\s*endif/g, ''))) plain = false; });
  return plain;
}

/** Pods that are a Swift package too, by the name a Podfile gives them: an app that keeps its Pods folder out of its
 *  repository still says which it takes. */
const podPackages = Object.fromEntries(['Alamofire/Alamofire', 'onevcat/Kingfisher', 'SwiftyJSON/SwiftyJSON', 'SnapKit/SnapKit', 'ReactiveX/RxSwift', 'SDWebImage/SDWebImage', 'SDWebImage/SDWebImageSwiftUI', 'Moya/Moya', 'kishikawakatsumi/KeychainAccess', 'evgenyneu/keychain-swift KeychainSwift', 'airbnb/lottie-ios', 'Swinject/Swinject', 'siteline/SwiftUI-Introspect Introspect', 'daltoniam/Starscream', 'socketio/socket.io-client-swift Socket.IO-Client-Swift', 'stephencelis/SQLite.swift', 'groue/GRDB.swift', 'jrendel/SwiftKeychainWrapper', 'marmelroy/Zip', 'weichsel/ZIPFoundation', 'krzyzanowskim/CryptoSwift', 'malcommac/SwiftDate', 'ninjaprox/NVActivityIndicatorView', 'hackiftekhar/IQKeyboardManager IQKeyboardManagerSwift', 'realm/realm-swift RealmSwift', 'google/GoogleSignIn-iOS GoogleSignIn', 'danielgindi/Charts', 'elai950/AlertToast', 'exyte/PopupView ExytePopupView', 'firebase/firebase-ios-sdk Firebase', 'hyperoslo/Cache', 'sunshinejr/SwiftyUserDefaults', 'ashleymills/Reachability.swift ReachabilitySwift', 'getsentry/sentry-cocoa Sentry', 'mxcl/PromiseKit', 'RevenueCat/purchases-ios RevenueCat', 'scalessec/Toast-Swift', 'marmelroy/PhoneNumberKit', 'simibac/ConfettiSwiftUI', 'AssistoLab/DropDown', 'dmytro-anokhin/url-image URLImage']
  .map((l) => { const [repo, pod] = l.split(' '); return [(pod ?? repo.split('/')[1]).toLowerCase(), `https://github.com/${repo}`]; }));

/** Every module the app at `root` (its Xcode `projects`) can import from its packages and pods:
 *  name → { files, resources, defines, from }, and what is not given: name → why. */
export async function packageModules(root, projects, cache) {
  const modules = new Map(), without = new Map(), macros = new Map(), pins = new Map(), queue = [];
  walkResolved(root, pins);
  const seen = new Set();
  const want = (url, need) => { if (!seen.has(key(url))) { seen.add(key(url)); queue.push([url, need]); } };
  for (const p of projects) for (const o of Object.values(parsePlist(readFileSync(join(p, 'project.pbxproj'), 'utf8')).objects)) {
    if (o.isa !== 'XCRemoteSwiftPackageReference') continue;
    const r = o.requirement ?? {};
    want(o.repositoryURL, { exact: r.kind === 'exactVersion' ? r.version : undefined, minor: r.kind === 'upToNextMinorVersion' ? r.minimumVersion : undefined, from: r.minimumVersion, branch: r.branch, revision: r.revision });
  }
  // Its pods, where they are packages too, at the version it was made with.
  const podfiles = [], locks = []; let carried = false;
  walk(root, (p, dir) => { if (dir) { if (basename(p) === 'Pods') { carried = true; return false; } return true; } if (basename(p) === 'Podfile') podfiles.push(p); if (basename(p) === 'Podfile.lock') locks.push(p); });
  if (podfiles.length && !carried) {
    const lock = locks.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const f of podfiles) for (const m of readFileSync(f, 'utf8').matchAll(/^\s*pod\s+['"]([^'"\/]+)[^'"]*['"](?:\s*,\s*['"]\s*(~>|>=|=)?\s*([\d.]+)['"])?/gm)) {
      const url = podPackages[m[1].toLowerCase()]; if (!url) continue;
      const at = new RegExp(`^  - "?${m[1].replace(/\W/g, '\\$&')}(?:/[^ ]*)? \\(([\\d.]+)\\)`, 'm').exec(lock)?.[1];
      want(url, at ? { exact: at } : { from: m[3] });
    }
  }
  // The app's own local packages ask for some too.
  walk(root, (p, dir) => { if (dir) return !/\/(Pods|Carthage)$/.test(p); if (basename(p) === 'Package.swift') for (const d of manifest(readFileSync(p, 'utf8')).packages) want(d.url, d); });
  while (queue.length) {
    await Promise.all(queue.splice(0).map(async ([url, need]) => {
      const name = normal(url).split('/').pop();
      try {
        const rev = pins.get(key(url)) ?? await revision(normal(url), need); const dir = await clone(url, rev, cache);
        if (!existsSync(join(dir, 'Package.swift'))) { without.set(name, 'no Package.swift'); return; }
        const m = manifest(readFileSync(join(dir, 'Package.swift'), 'utf8'));
        const read = m.targets.map((t) => [t, sources(dir, t)]);
        // Half in C, and none of it a view's: what its Swift is told of the system, its C is.
        const beside = read.some(([, s]) => s.c) && !read.some(([, s]) => s.files?.some((f) => /^\s*(?:@\w+\s+)*import\s+(?:UIKit|SwiftUI)\b/m.test(readFileSync(f, 'utf8'))));
        for (const [t, s] of read) { const id = t.name.replace(/\W/g, '_'); if (s.files) modules.set(id, { ...s, beside, from: `${name}@${rev.slice(0, 12)}` }); else { without.set(id, s.why); if (s.macro) macros.set(id, { ...s.macro, from: `${name}@${rev.slice(0, 12)}` }); } }
        for (const d of m.packages) want(d.url, d);
      } catch (e) { without.set(name, e.message); }
    }));
  }
  // Pods the app carries: a module is its folder's Swift files, named by its module map.
  walk(root, (p, dir) => {
    if (!dir || basename(p) !== 'Pods') return;
    for (const pod of readdirSync(p, { withFileTypes: true })) {
      if (!pod.isDirectory() || /^(Target Support Files|Local Podspecs|Headers|Pods\.xcodeproj)$/.test(pod.name)) continue;
      const map = join(p, 'Target Support Files', pod.name, `${pod.name}.modulemap`);
      const id = (existsSync(map) && /module (\w+)/.exec(readFileSync(map, 'utf8'))?.[1]) || pod.name.replace(/\W/g, '_');
      const files = []; walk(join(p, pod.name), (f, d) => { if (!d && f.endsWith('.swift')) files.push(f); });
      if (files.length) modules.set(id, { files, defines: [], from: `pod ${pod.name}` }); else without.set(id, 'C or Objective-C, or a binary');
    }
    return false;
  });
  return { modules, without, macros };
}

function walkResolved(root, pins) {
  const visit = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory() && e.name !== '.git' && e.name !== 'Pods') visit(p);
    else if (e.isFile() && e.name === 'Package.resolved') { const j = JSON.parse(readFileSync(p, 'utf8')); for (const x of j.pins ?? j.object?.pins ?? []) { const url = x.location ?? x.repositoryURL; if (url && x.state?.revision) pins.set(key(url), x.state.revision); } }
  } };
  visit(root);
}
