// An iOS app's (or a package's) Swift source as Linux compiles it, and what it then imports: shared by
// survey.mjs and launch.mjs, so that what is surveyed is what is built.
import { stripped } from '../../swift/linux-renderer/objc-free.mjs';

const coreFoundation = [...['CFTypeRef', 'CFString', 'CFDictionary', 'CFMutableDictionary', 'CFArray', 'CFMutableArray', 'CFData', 'CFMutableData', 'CFURL', 'CFNumber', 'CFBoolean', 'CFError', 'CFPropertyList', 'CFUUID'].map((n) => ['typealias', n]), ...['kCFBundleVersionKey', 'kCFBundleNameKey', 'kCFBundleIdentifierKey', 'kCFBundleExecutableKey', 'kCFBooleanTrue', 'kCFBooleanFalse', 'NSURLAuthenticationMethodServerTrust'].map((n) => ['let', n]), ...['CFDataCreateMutable', 'CFURLCreateWithString', 'sysctlbyname'].map((n) => ['func', n]), ['class', 'DateComponentsFormatter']];

/** The source rewritten: no Objective-C names, submodules as their framework, `os(iOS)` read as true. */
export function linuxSource(text) {
  const free = stripped(text); const objc = free !== null; if (objc) text = free;
  // A framework's submodule (`import os.log`, `import UIKit.UIDevice`): the framework.
  text = text.replace(/^(\s*(?:@\w+\s+)*import\s+\w+)\.[\w.]+[ \t]*$/gm, '$1');
  // Progress() is NSObject's on iOS, and Linux's Progress has none (an app's own Progress is another).
  if (!/\b(?:class|struct|enum)\s+Progress\b/.test(text)) text = text.replace(/\bProgress\(\)/g, 'Progress(totalUnitCount: 0)').replace(/(:\s*Progress\s*=\s*)\.init\(\)/g, '$1.init(totalUnitCount: 0)').replace(/(\bprogress\s*=\s*)\.init\(\)/g, '$1.init(totalUnitCount: 0)');
  text = plainInits(text);
  // A scoped import does not win over an overload: these are called by their module.
  text = text.replace(/(?<![\w.])(CFDataCreateMutable|CFURLCreateWithString|sysctlbyname)(?=\s*\()/g, 'AppleAdditions.$1');
  // Declared by LinkPresentation, which UIKit is not made with here: only the share sheet calls it.
  text = text.replace(/\boverride\s+((?:(?:public|open)\s+)*func\s+activityViewControllerLinkMetadata\b)/g, '$1');
  // Foundation marks it unavailable on Linux: AppleAdditions' own.
  text = text.replace(/(\bprotectionSpace\s*\.\s*)serverTrust\b/g, '$1motuServerTrust');
  // An Objective-C protocol's optional method, asked for as such (`delegate?.scene?(scene, openURLContexts: urls)`):
  // the stand-ins give each a default. What is called with a label is a method, never an optional closure.
  text = text.replace(/(\.\w+)\?(?=\((?:\w+:|[^()]*,\s*\w+:))/g, '$1');
  const ios = text.replace(/^(\s*#(?:else)?if\b.*)$/gm, (l) => l.replace(/\bos\(iOS\)/g, 'canImport(UIKit)').replace(/\btargetEnvironment\(simulator\)/g, 'canImport(UIKit)'));
  // Core Foundation's names as Foundation's classes (AppleAdditions says why), on the first line: lines keep
  // their numbers.
  const cf = coreFoundation.filter(([, n]) => new RegExp(`\\b${n}\\b`).test(ios)).map(([k, n]) => `import ${k} AppleAdditions.${n}; `).join('');
  // UIKit brings CoreImage, ImageIO and Security on iOS; here CoreImage is made with UIKit.
  const brought = /^\s*(?:@\w+\s+)*import\s+(?:SwiftUI|UIKit)\b/m.test(ios) ? [['CoreImage', /\bCI(?:Image|Filter|Context|Color|Vector)\b/], ['ImageIO', /\bk?CGImage(?:Source|Destination|Property)/], ['Security', /\bSec[A-Z]\w+\(|\bkSec[A-Z]/]].filter(([, r]) => r.test(ios)).map(([m]) => `import ${m}; `).join('') : '';
  const head = brought + cf;
  if (head) return { text: head + (/^\s*#/.test(ios) ? '\n' : '') + ios, objc, osIOS: ios !== text };
  return { text: ios, objc, osIOS: ios !== text };
}

/** A `#if` condition's value. What is not known (a flag of the build) is `flags`' to say, else false. */
export function holds(condition, { canImport, flags = new Set(['DEBUG']) }) {
  const tokens = condition.replace(/\/\/.*$|\/\*.*?\*\//g, '').match(/&&|\|\||!|[()]|[\w.]+\s*\([^()]*\)|[\w.]+/g) ?? []; let i = 0;
  const atom = () => {
    const t = tokens[i++];
    if (t === '!') return !atom();
    if (t === '(') { const v = or(); i++; return v; }
    if (t === undefined || t === 'false') return false;
    if (t === 'true') return true;
    const call = /^(\w+)\s*\(\s*([^()]*?)\s*\)$/.exec(t);
    if (!call) return flags.has(t);
    const [, f, a] = call;
    if (f === 'canImport') return canImport(a.split(/[,.]/)[0].trim());
    if (f === 'os') return a === 'Linux';
    if (f === 'arch') return a === 'x86_64';
    if (f === 'swift' || f === 'compiler') { const m = /(>=|<)\s*(\d+)(?:\.(\d+))?/.exec(a); if (!m) return true; const at = +m[2] < 6 || (+m[2] === 6 && +(m[3] ?? 0) <= 3); return m[1] === '>=' ? at : !at; }
    return false;
  };
  const and = () => { let v = atom(); while (tokens[i] === '&&') { i++; const w = atom(); v = v && w; } return v; };
  const or = () => { let v = and(); while (tokens[i] === '||') { i++; const w = and(); v = v || w; } return v; };
  return or();
}

/** The modules a source imports where its `#if`s hold. */
export function importsOf(text, conditions) {
  const out = new Set(), stack = []; // each: { live, taken, outer }
  let live = true;
  for (const line of text.split('\n')) {
    const d = /^\s*#(if|elseif|else|endif)\b(.*)$/.exec(line);
    if (d) {
      const top = stack.at(-1);
      if (d[1] === 'if') { const v = live && holds(d[2], conditions); stack.push({ outer: live, taken: v }); live = v; }
      else if (d[1] === 'elseif' && top) { live = top.outer && !top.taken && holds(d[2], conditions); top.taken ||= live; }
      else if (d[1] === 'else' && top) { live = top.outer && !top.taken; top.taken = true; }
      else if (d[1] === 'endif' && top) { live = top.outer; stack.pop(); }
      continue;
    }
    if (!live) continue;
    for (const part of line.split(';')) {
      const m = /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|internal|private|fileprivate|package)\s+)?import\s+(?:(?:struct|class|enum|protocol|func|var|let|typealias)\s+)?(\w+)/.exec(part);
      if (!m) break;
      out.add(m[1]);
    }
  }
  return out;
}

/** UIKit's `init()` is a convenience, inherited by a subclass that overrides the designated initializers; the
 *  stand-in's is a designated one, which is not. A class that overrides one of UIKit's gets it back, on its own line. */
const conveniences = [[/\boverride\s+(?:(?:public|open|internal)\s+)?init\s*\(\s*frame\b(?:\s+\w+)?\s*:\s*CGRect\s*\)/, 'frame: .zero'],
  [/\boverride\s+(?:(?:public|open|internal)\s+)?init\s*\(\s*nibName\b/, 'nibName: nil, bundle: nil'],
  [/\boverride\s+(?:(?:public|open|internal)\s+)?init\s*\(\s*style\b[^)]*\breuseIdentifier\b/, 'style: .default, reuseIdentifier: nil']];
function plainInits(text) {
  const edits = [];
  for (const c of text.matchAll(/^([^\n/"]*)\bclass\s+(?!func\b|var\b|let\b)\w+[^{}\n]*:[^{}]*\{/gm)) {
    const start = c.index + c[0].length;
    // The class's own members: what is in deeper blocks is left out.
    let own = '', depth = 0;
    for (const ch of text.slice(start, blockEnd(text, start) - 1)) { if (ch === '{') depth++; if (!depth) own += ch; if (ch === '}') depth--; }
    // `public override init` as `override public init`.
    const flat = own.replace(/\b(public|open|internal)\s+override\b/g, 'override $1');
    if (/(?<![.\w])init\s*\(\s*\)/.test(flat)) continue;
    const args = conveniences.find(([r]) => r.test(flat))?.[1];
    if (args) edits.push([start, ` ${/\b(public|open)\b/.test(c[1]) ? 'public ' : ''}override convenience init() { self.init(${args}) }; `]);
  }
  return edits.reverse().reduce((t, [at, code]) => t.slice(0, at) + code + t.slice(at), text);
}

/** Where the block opened just before `at` ends. */
function blockEnd(text, at) { let depth = 1, i = at; while (i < text.length && depth) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++; } return i; }

/** A module's sources, by file: `@objc` methods of an extension can be overridden on iOS, where a call finds the
 *  subclass's by name; Swift alone cannot. The subclass's goes by another name, and one without parameters is
 *  still found: the extension's asks first whether it is that subclass. Only a method the module declares once,
 *  in that extension: any other override is an ordinary one. */
export function extensionOverrides(files) {
  const declarations = new Map(), found = new Map();
  for (const [f, text] of files) {
    for (const m of text.matchAll(/^(.*?)\bfunc\s+(\w+)\s*[(<]/gm)) if (!/\boverride\b|\/\//.test(m[1])) declarations.set(m[2], (declarations.get(m[2]) ?? 0) + 1);
    for (const e of text.matchAll(/^[ \t]*(?:(?:public|open|private|fileprivate|internal|@\w+)\s+)*extension\s+([\w.]+)[^{]*\{/gm)) {
      const start = e.index + e[0].length;
      for (const m of text.slice(start, blockEnd(text, start)).matchAll(/^\s*(?:(?:public|open|internal|@\w+)\s+)*func\s+(\w+)\s*(\([^)]*\))[^{\n]*\{/gm)) found.set(m[1], { file: f, at: start + m.index + m[0].length, bare: m[2] === '()' });
    }
  }
  const edits = new Map(); // file: [[at, length, text]]
  const edit = (f, ...e) => edits.set(f, [...(edits.get(f) ?? []), e]);
  for (const [f, text] of files) for (const m of text.matchAll(/\boverride\s+((?:(?:public|open|internal)\s+)*func\s+)(\w+)(?=\s*\()/g)) {
    const d = found.get(m[2]); if (!d || declarations.get(m[2]) !== 1) continue;
    const type = [...text.slice(0, m.index).matchAll(/^[ \t]*(?:(?:public|open|final|internal|private|fileprivate|@\w+)\s+)*class\s+(?!func\b|var\b)(\w+)[^{]*\{/gm)].filter((c) => blockEnd(text, c.index + c[0].length) > m.index).at(-1)?.[1];
    if (!type) continue;
    edit(f, m.index, m[0].length, `${m[1]}_motu_${m[2]}`);
    if (d.bare) edit(d.file, d.at, 0, ` if let own = self as? ${type} { return own._motu_${m[2]}() }; `);
  }
  return files.map(([f, text]) => [f, (edits.get(f) ?? []).sort((a, b) => b[0] - a[0]).reduce((t, [at, n, s]) => t.slice(0, at) + s + t.slice(at + n), text)]);
}
