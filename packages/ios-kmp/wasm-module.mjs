// node wasm-module.mjs <compileSync dir> <out>: what Kotlin/Wasm made of a module (its .wasm and the scripts
// that load it), as a page's worker loads it: <out>/kotlin.mjs, the module optimised beside it.
//
//   WASM_OPT   binaryen's wasm-opt, when it is not on the PATH
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [from, out] = process.argv.slice(2);
const files = readdirSync(from), wasm = files.find((f) => f.endsWith('.wasm')), name = wasm.slice(0, -5);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of files.filter((f) => f.endsWith('.mjs'))) cpSync(join(from, f), join(out, f));

// kotlinx-datetime names js-joda (time zones). A worker resolves no package by name, and a module that calls
// none of it needs none.
const script = join(out, `${name}.import-object.mjs`);
let text = readFileSync(script, 'utf8');
text = text.replace(/^import \* as (\S+) from '(@[^']+|[^.'][^']*)';$/gm, (line, id, library) => {
  const uses = (name) => text.match(new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`, 'g')).length;
  // The import, and the constant that renames it.
  const alias = text.match(new RegExp(`^const (\\S+) = ${id};$`, 'm'))?.[1];
  if (uses(id) > (alias ? 2 : 1) || (alias && uses(alias) > 1)) throw new Error(`the Kotlin calls the JavaScript library ${library}: the page has no such module yet`);
  return `const ${id} = {}; // ${library}: named, never called`;
});
writeFileSync(script, text);
writeFileSync(join(out, 'kotlin.mjs'), `export * from './${name}.mjs';\n`);

// Only what browsers have: the features Kotlin compiles with.
const features = ['gc', 'reference-types', 'exception-handling', 'bulk-memory', 'nontrapping-float-to-int', 'sign-ext', 'multivalue'].map((f) => `--enable-${f}`);
execFileSync(process.env.WASM_OPT ?? 'wasm-opt', [...features, '--closed-world', '--traps-never-happen', '-O3', '--gufa', '--type-merging', '-Oz', join(from, wasm), '-o', join(out, wasm)], { stdio: 'inherit' });
