// node objc-free.mjs <sources> <mirror>: an app target's sources as Linux can compile them, when they
// declare Objective-C names. Swift on Linux has no Objective-C runtime: `@objc`, `@objc(Name)` and
// `@objcMembers` do not compile there ("Objective-C interoperability is disabled"). Apps write them
// mostly where Core Data wants them: `@objc(Trip) public class Trip: NSManagedObject` and
// `@objc(addStopsObject:) @NSManaged public func addToStops(_:)`, Xcode's own class files.
//
// The mirror is a folder of links to <sources>, except each Swift file that declares one: that file is
// written again with those attributes taken out, and nothing else changed (the app's files are never
// written). What the attributes did on iOS is done otherwise on Linux: the model's unqualified class
// names are qualified with the target's module (the CoreDataModels plugin), and @NSManaged accessors are
// supplied at link time (managed-accessors.mjs).
// `#selector(UIResponder.resignFirstResponder)` becomes `Selector("resignFirstResponder")`, the same name.
//
// Three more things the runtime does on iOS are written out: `#selector(f(_:))` is Selector("f(_:)"), a name
// nothing calls, `#keyPath(T.a.b)` is "a.b", and @UIApplicationDelegateAdaptor is told how to make its delegate.
//
// And a compiler bug is stepped around: Swift on Linux (6.3) frees a Swift error caught with
// `catch let error as NSError` twice, and the app crashes some time later. The same catch is written
// `catch let caught { let error = caught as NSError`, which always matches too.
//
// Prints "mirror" when the target needs one (it is then at <mirror>), "none" when not (<mirror> is
// removed): a host compiles the target from the mirror when it exists.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// An attribute, not text that only looks like one: outside comments and string literals.
const attribute = /@objcMembers\b|@objc\b(\s*\([^)]*\))?/g;

/** `#selector(UIResponder.resignFirstResponder)`, `#selector(self.save(_:))`: the expression Swift checks. */
const selector = /#selector\(\s*(?:(?:getter|setter):\s*)?[\w.]*?(\w+(?:\([\w:]*\))?)\s*\)/y;

/** The Swift source without its Objective-C names, or null when it has none. */
export function stripped(text) {
  let out = '';
  let changed = false;
  let i = 0;
  while (i < text.length) {
    // Comments and string literals are kept as they are.
    if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      out += text.slice(i, stop); i = stop; continue;
    }
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop); i = stop; continue;
    }
    if (text[i] === '"') {
      const triple = text.startsWith('"""', i);
      const close = triple ? '"""' : '"';
      let j = i + close.length;
      while (j < text.length && !text.startsWith(close, j)) j += text[j] === '\\' ? 2 : 1;
      const stop = Math.min(text.length, j + close.length);
      out += text.slice(i, stop); i = stop; continue;
    }
    // `#selector(Type.method(_:))` is its name: Selector("method(_:)"). It compiles; nothing on Linux calls
    // a method by name, so what it is handed to (a target-action, a notification) never fires it.
    if (text.startsWith('#selector', i)) {
      const open = /^#selector\s*\(/.exec(text.slice(i, i + 40));
      let j = i + (open?.[0].length ?? 0), depth = 1;
      const start = j;
      while (open && j < text.length && depth > 0) { if (text[j] === '(') depth++; else if (text[j] === ')') depth--; j++; }
      if (open && depth === 0) {
        const inside = text.slice(start, j - 1).trim().replace(/^[gs]etter:\s*/, '');
        // The last name, its argument labels with it; its lines kept, so every line is still where it was.
        const name = /([\w`]+\s*(?:\([^()]*\))?)(?:\s+as\s[\s\S]*)?$/.exec(inside)?.[1].replace(/[\s`]/g, '') ?? inside;
        out += `Selector(${JSON.stringify(name)})${'\n'.repeat((text.slice(i, j).match(/\n/g) ?? []).length)}`;
        i = j; changed = true; continue;
      }
    }
    // `#keyPath(Type.a.b)` is the string "a.b".
    if (text.startsWith('#keyPath', i)) {
      const path = /^#keyPath\s*\(\s*([\w.`]+)\s*\)/.exec(text.slice(i, i + 300));
      if (path) {
        const parts = path[1].replaceAll('`', '').split('.');
        while (parts.length > 1 && /^[A-Z]/.test(parts[0])) parts.shift();
        out += JSON.stringify(parts.join('.')); i += path[0].length; changed = true; continue;
      }
    }
    // Observing by a property's name (Foundation's, on NSObject): on Linux the method is the class's own.
    if (text.startsWith('override', i) && !/\w/.test(text[i - 1] ?? '')) {
      const observes = /^override(?=\s+(?:(?:public|open)\s+)?func\s+observeValue\s*\(\s*forKeyPath\b)/.exec(text.slice(i, i + 200));
      if (observes) { i += observes[0].length; while (text[i] === ' ') i++; changed = true; continue; }
    }
    if (text.startsWith('super.observeValue', i)) {
      const call = /^super\.observeValue\s*\([^()]*\)/.exec(text.slice(i, i + 400));
      if (call) { out += `()${'\n'.repeat((call[0].match(/\n/g) ?? []).length)}`; i += call[0].length; changed = true; continue; }
    }
    // Every error is an NSError: `catch let e as NSError {` catches what `catch let caught {` does.
    if (text.startsWith('catch', i) && !/\w/.test(text[i - 1] ?? '')) {
      const caught = /^catch\s*(\(?)\s*let\s+(\w+)\s+as\s+NSError\s*(\)?)(\s*(?:where\b[^{]*)?)\{/.exec(text.slice(i, i + 400));
      if (caught && !!caught[1] === !!caught[3]) {
        const [all, , name, , where] = caught;
        out += `catch let motuCaught ${where.replace(new RegExp(`(?<![\\w.])${name}\\b`, 'g'), '(motuCaught as NSError)') || ' '}{ let ${name} = motuCaught as NSError; _ = ${name};`;
        out += '\n'.repeat((all.match(/\n/g) ?? []).length - (where.match(/\n/g) ?? []).length);
        i += all.length; changed = true; continue;
      }
    }
    // A scene's delegate, which UIKit makes from its class.
    if (text[i] === '.') {
      const scene = /^\.delegateClass(\s*=\s*)([\w.]+)\.self\b/.exec(text.slice(i, i + 300));
      if (scene) { out += `.motuDelegate${scene[1]}(${scene[2]}.self, { ${scene[2]}() })`; i += scene[0].length; changed = true; continue; }
    }
    // The app's delegate, by its type: on iOS the runtime makes one. Here the source says how.
    if (text[i] === '@') {
      const adaptor = /^@UIApplicationDelegateAdaptor\b(?:\s*\(\s*([\w.]+)\.self\s*\)|(?=\s+(?:(?:private|fileprivate|internal|public|static)(?:\(set\))?\s+)*var\s+\w+\s*:\s*([\w.]+)))/.exec(text.slice(i, i + 300));
      if (adaptor) {
        const type = adaptor[1] ?? adaptor[2];
        out += `@UIApplicationDelegateAdaptor(${type}.self, make: { ${type}() })`;
        i += adaptor[0].length; changed = true; continue;
      }
      attribute.lastIndex = i;
      const m = attribute.exec(text);
      if (m && m.index === i) {
        changed = true;
        i += m[0].length;
        // The space after it goes too, so `@objc(Trip) public class` reads `public class`.
        while (text[i] === ' ') i++;
        continue;
      }
    }
    if (text[i] === '#') {
      // By name: UIKit's stub answers the selectors it knows (Device/UIKit/Selector.swift).
      selector.lastIndex = i;
      const m = selector.exec(text);
      if (m) {
        changed = true;
        out += `Selector(${JSON.stringify(m[1])})`;
        i += m[0].length;
        continue;
      }
    }
    out += text[i]; i++;
  }
  return changed ? out : null;
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    // Folders are made again (a catalog read by enumerating its folders does not enter a linked one);
    // only files are linked.
    if (stat.isDirectory()) yield* files(path);
    else yield path;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [sources, mirror] = process.argv.slice(2).map((p) => p && resolve(p));
  if (!sources || !mirror) {
    console.error('usage: node objc-free.mjs <sources> <mirror>');
    process.exit(2);
  }
  const rewritten = new Map();
  const all = [...files(sources)];
  for (const path of all) {
    if (!path.endsWith('.swift')) continue;
    const text = stripped(readFileSync(path, 'utf8'));
    if (text !== null) rewritten.set(path, text);
  }
  rmSync(mirror, { recursive: true, force: true });
  if (rewritten.size === 0) {
    console.log('none');
    process.exit(0);
  }
  for (const path of all) {
    const target = join(mirror, relative(sources, path));
    mkdirSync(join(target, '..'), { recursive: true });
    // The copy reports its diagnostics at the app's own file and lines (no line moved).
    if (rewritten.has(path)) writeFileSync(target, `#sourceLocation(file: ${JSON.stringify(path)}, line: 1)\n${rewritten.get(path)}`);
    else if (!existsSync(target)) symlinkSync(path, target);
  }
  console.error(`objc-free: ${rewritten.size} file(s) of ${relative(process.cwd(), sources)} without Objective-C attributes → ${relative(process.cwd(), mirror)}`);
  console.log('mirror');
}
