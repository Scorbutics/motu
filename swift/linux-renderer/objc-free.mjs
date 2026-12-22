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
// Prints "mirror" when the target needs one (it is then at <mirror>), "none" when not (<mirror> is
// removed): a host compiles the target from the mirror when it exists.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const [sources, mirror] = process.argv.slice(2).map((p) => p && resolve(p));
if (!sources || !mirror) {
  console.error('usage: node objc-free.mjs <sources> <mirror>');
  process.exit(2);
}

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
    if (text[i] === '@') {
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
    // The copy reports its diagnostics at the app's own file and lines (only attributes went, no line).
    if (rewritten.has(path)) writeFileSync(target, `#sourceLocation(file: ${JSON.stringify(path)}, line: 1)\n${rewritten.get(path)}`);
    else if (!existsSync(target)) symlinkSync(path, target);
  }
  console.error(`objc-free: ${rewritten.size} file(s) of ${relative(process.cwd(), sources)} without Objective-C attributes → ${relative(process.cwd(), mirror)}`);
  console.log('mirror');
}
