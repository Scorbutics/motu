// A package's own macros (`@Reducer`, `#Lorem`): compiled for the compiler that is here, which carries the
// SwiftSyntax they are written with, and loaded by it.
//
// THIS RUNS A PACKAGE'S CODE, IN THE COMPILER: what loads one runs without a network (`offline`).
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { importsOf } from './sources.mjs';

const run = (cmd, a) => new Promise((done) => execFile(cmd, a, { maxBuffer: 1 << 28 }, (error, stdout, stderr) => done({ code: error ? error.code ?? 1 : 0, log: stderr + stdout })));
let cut; /** A command and its arguments with no network, where the system lets one be cut off. */
export const offline = (cmd, a) => { cut ??= spawnSync('unshare', ['-rn', 'true']).status === 0; return cut ? ['unshare', ['-rn', cmd, ...a]] : [cmd, a]; };

/** The macros' modules a source names. */
export const macrosNamed = (text) => [...text.matchAll(/#externalMacro\s*\(\s*module:\s*"(\w+)"/g)].map((m) => m[1]);

/** What SwiftCompilerPlugin gives a macro's module, which the compiler loads by its types' names; and the marks of the
 *  versions of SwiftSyntax it is not older than. */
async function support(swiftc, dir) {
  const host = resolve(dirname(swiftc), '../lib/swift/host');
  if (!existsSync(join(dir, 'done'))) {
    const at = `${dir}~${process.pid}`; mkdirSync(at, { recursive: true });
    writeFileSync(join(at, 'plugin.swift'), '@_exported import SwiftSyntaxMacros\npublic protocol CompilerPlugin { init(); var providingMacros: [any Macro.Type] { get } }\n');
    writeFileSync(join(at, 'empty.swift'), '');
    await run(swiftc, ['-c', '-wmo', '-emit-module', '-parse-as-library', '-module-name', 'SwiftCompilerPlugin', '-I', host, '-o', join(at, 'plugin.o'), '-emit-module-path', join(at, 'SwiftCompilerPlugin.swiftmodule'), join(at, 'plugin.swift')]);
    for (const v of [509, 510, 600, 601, 602]) await run(swiftc, ['-emit-module', '-parse-as-library', '-module-name', `SwiftSyntax${v}`, '-emit-module-path', join(at, `SwiftSyntax${v}.swiftmodule`), join(at, 'empty.swift')]);
    writeFileSync(join(at, 'done'), '');
    try { renameSync(at, dir); } catch { rmSync(at, { recursive: true, force: true }); }
  }
  return host;
}

/** The library of a macro's module: its path, or why there is none. `modules`: name → { files, from }, the packages'
 *  modules, one of which it may be written with. */
export async function macroLibrary(name, macro, { swiftc, cache, modules, defines = [] }) {
  const base = join(cache, 'support'), host = await support(swiftc, base);
  const there = new Set([...readdirSync(host), ...readdirSync(base)].filter((f) => f.endsWith('.swiftmodule')).map((f) => f.slice(0, -12)));
  const order = [], why = [];
  const visit = (id, m) => {
    if (order.some((o) => o.id === id)) return; const entry = { id, m };
    const imported = new Set(m.files.flatMap((f) => [...importsOf(readFileSync(f, 'utf8'), { canImport: (x) => there.has(x) || x === 'Foundation', flags: new Set(defines) })]));
    for (const i of imported) if (!there.has(i) && modules.get(i)?.files?.length) visit(i, modules.get(i));
    order.push(entry);
  };
  visit(name, macro);
  const key = createHash('sha256').update(readFileSync(swiftc.replace(/swiftc$/, 'swiftc')).subarray(0, 4096)); for (const o of order) for (const f of o.m.files) key.update(readFileSync(f));
  const dir = join(cache, `${name}-${key.digest('hex').slice(0, 16)}`), library = join(dir, `lib${name}.so`), failed = join(dir, 'why');
  if (existsSync(library)) return { library }; if (existsSync(failed)) return { why: readFileSync(failed, 'utf8') };
  const at = `${dir}~${process.pid}`; mkdirSync(at, { recursive: true });
  const libraries = readdirSync(host).filter((f) => /^libSwift(?!InProc).*\.so$/.test(f)).map((f) => `-l${f.slice(3, -3)}`), objects = [join(base, 'plugin.o')];
  for (const { id, m } of order) {
    // The compiler asks for the module's types: nothing of it is a program.
    const files = m.files.map((f, i) => { const to = join(at, `${id}~${i}~${basename(f)}`); writeFileSync(to, readFileSync(f, 'utf8').replace(/^\s*@main\b/gm, '').replace(/^(\s*)(?:public|package|internal|private|fileprivate)\s+import\b/gm, '$1import').replace(/^\s*import\s+(?:SwiftUI|UIKit|AppKit|Metal|MetalKit|Cocoa|os|OSLog|Combine)\b.*$/gm, '')); return to; });
    const object = join(at, `${id}.o`);
    const r = await run(swiftc, ['-c', '-wmo', '-parse-as-library', '-suppress-warnings', '-swift-version', '5', '-package-name', 'macros', '-Xfrontend', '-import-module', '-Xfrontend', 'Foundation', '-enable-bare-slash-regex', '-module-name', id, '-I', host, '-I', base, '-I', at, '-emit-module', '-emit-module-path', join(at, `${id}.swiftmodule`), ...defines.map((d) => `-D${d}`), '-o', object, ...files]);
    if (r.code) { why.push(`${id}: ${r.log.split('\n').find((l) => / error: /.test(l))?.replace(/^.*error: /, '') ?? 'does not compile'}`); break; }
    objects.push(object);
  }
  if (!why.length) { const r = await run(swiftc, ['-emit-library', '-module-name', name, '-L', host, '-Xlinker', '-rpath', '-Xlinker', host, ...libraries, '-o', join(at, `lib${name}.so`), ...objects]); if (r.code) why.push(r.log.trim().split('\n').at(-1)); }
  if (why.length) writeFileSync(join(at, 'why'), why[0]);
  try { renameSync(at, dir); } catch { rmSync(at, { recursive: true, force: true }); }
  return why.length ? { why: why[0] } : { library };
}
