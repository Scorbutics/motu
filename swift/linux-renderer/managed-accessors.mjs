#!/usr/bin/env node
// The accessors Core Data supplies at run time on iOS for an app's @NSManaged declarations, supplied on
// Linux at link time (docs/proposals/ios-coredata-swiftdata.md, the spike): Swift on Linux compiles
// `@NSManaged var title: String?` and leaves its getter and setter undefined. This reads a module's
// object files for those undefined symbols (llvm-nm), demangles them (swift-demangle), and writes each
// as a method of NSManagedObject under the symbol's own name (@_silgen_name): a method takes its object
// as an accessor of the app's class does, so the app's calls land on it. It reads and writes the
// object's values by key, as Core Data's accessors do.
//
//   node managed-accessors.mjs <out.swift> <object file or directory>...
//
// An app's own class in a type (a relationship) is NSManagedObject in the method: the same reference.
// Writes an empty file when no @NSManaged is undefined. Exits 2 when a tool is missing.
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [out, ...inputs] = process.argv.slice(2);
if (!out || !inputs.length) {
  console.error('usage: managed-accessors.mjs <out.swift> <object file or directory>...');
  process.exit(2);
}
const objects = inputs.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.o')).map((f) => join(p, f)) : [p]));

const run = (tool, args, input) => {
  try { return execFileSync(tool, args, { input, encoding: 'utf8', maxBuffer: 1 << 28 }); }
  catch (e) { if (e.code === 'ENOENT') { console.error(`managed-accessors: ${tool} is not on the PATH`); process.exit(2); } throw e; }
};
// The module's own symbols left undefined in every one of its object files: those no file defines.
const symbols = (flag) => (objects.length ? run('llvm-nm', [flag, '--just-symbol-name', ...objects]).split('\n').filter((s) => s.startsWith('$s')) : []);
const defined = new Set(symbols('--defined-only'));
// The module: the one most of the defined symbols are of ($s<length><name>…).
const counts = new Map();
for (const s of defined) { const m = /^\$s(\d+)/.exec(s); if (m) { const name = s.slice(2 + m[1].length, 2 + m[1].length + Number(m[1])); counts.set(name, (counts.get(name) ?? 0) + 1); } }
const module = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
const own = (s) => { const m = /^\$s(\d+)/.exec(s); return m && s.slice(2 + m[1].length, 2 + m[1].length + Number(m[1])) === module; };
const mangled = [...new Set(symbols('--undefined-only'))].filter((s) => !defined.has(s) && own(s));
const demangled = mangled.length ? run('swift-demangle', ['--simplified=false'], mangled.join('\n')).split('\n') : [];

// Spelled here, outside the app's module: Swift's and Foundation's types by their names; the app's own
// types (its managed object classes) as NSManagedObject.
const swiftType = (type, appModules) => type
  .replace(/\b(Swift|Foundation|FoundationEssentials|_StringProcessing)\./g, '')
  .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Z][A-Za-z0-9_.]*)/g, (m, module) => (appModules.has(module) ? 'CoreData.NSManagedObject' : m));

const numeric = new Set(['Int', 'Int16', 'Int32', 'Int64', 'Int8', 'UInt', 'UInt16', 'UInt32', 'UInt64', 'UInt8']);
const getter = (key, type) => {
  if (type.endsWith('?')) return `value(forKey: "${key}") as? ${type.slice(0, -1)}`;
  if (numeric.has(type)) return `_scalar("${key}")`;
  if (type === 'Double' || type === 'Float') return `_floating("${key}")`;
  if (type === 'Bool') return `_bool("${key}")`;
  return `value(forKey: "${key}") as! ${type}`;
};

const lines = [];
const appModules = new Set(module ? [module] : []);
const entries = mangled.map((symbol, i) => ({ symbol, text: demangled[i] ?? '' }));
let n = 0;
for (const { symbol, text } of entries) {
  let m = /^([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_.]*)\.([a-z_][A-Za-z0-9_]*)\.(getter|setter) : (.+)$/.exec(text);
  if (m && (symbol.endsWith('vg') || symbol.endsWith('vs'))) {
    const [, , owner, key, kind, rawType] = m;
    const type = swiftType(rawType, appModules);
    lines.push(`    // ${text}`);
    lines.push(kind === 'getter'
      ? `    @_silgen_name("${symbol}") func _managed${n++}() -> ${type} { ${getter(key, type)} }`
      : `    @_silgen_name("${symbol}") func _managed${n++}(_ newValue: __owned ${type}) { setValue(newValue, forKey: "${key}") }`);
    continue;
  }
  // Xcode's relationship accessors, declared @NSManaged: addToX / removeFromX, one object or a set.
  m = /^([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_.]*)\.(addTo|removeFrom)([A-Z][A-Za-z0-9_]*)\((.+)\) -> \(\)$/.exec(text);
  if (m && appModules.has(m[1])) {
    const [, , , verb, name, rawArgument] = m;
    const key = name[0].toLowerCase() + name.slice(1);
    const argument = swiftType(rawArgument, appModules);
    const call = verb === 'addTo' ? `_add(value, to: "${key}")` : `_remove(value, from: "${key}")`;
    lines.push(`    // ${text}`);
    lines.push(`    @_silgen_name("${symbol}") func _managed${n++}(_ value: ${argument}) { ${call} }`);
  }
}

writeFileSync(out, `// GENERATED by swift/linux-renderer/managed-accessors.mjs: the accessors of the app's @NSManaged
// declarations, which Core Data supplies at run time on iOS (${n} of them).
import CoreData
import Foundation

extension NSManagedObject {
${lines.join('\n')}
}
`);
console.error(`managed-accessors: ${n} accessor(s) for ${[...appModules].join(', ') || 'no module'}`);
