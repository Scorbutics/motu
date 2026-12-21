// Build the publishable packages.
//
// WHY THIS EXISTS AT ALL. motu's packages were consumed as raw TypeScript through symlinks into the
// checkout, which made every consumer compile motu's source under its own tsconfig and — the reason
// this got written — put motu's files OUTSIDE the consumer's tree. Node resolution walks up from a
// module's real path, so `import 'react'` inside `packages/react/src` never reached the host's copy;
// it found whatever sat next to motu, or nothing. A package installed into the host's node_modules
// walks up into the HOST's tree, so `react` resolves to the host's own copy and the peerDependency
// works the way it was always declared. That is the whole point of building this.
//
// TWO CONVENTIONS MEET HERE, and they disagree about file extensions:
//   source  — extensionless relative imports, because a BUNDLER resolves them and Turbopack cannot
//             map '.js' to '.ts' (see 19ce988).
//   output  — explicit '.js', because NODE resolves these and ESM has no extension search.
// So the emit is rewritten below. It is not a workaround for either side; each is right about its own
// consumer, and this is the seam between them.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Dependency order. A package's `types` points at its own dist, so a dependent cannot typecheck
// until its dependencies have emitted their declarations.
const COMPILED = [
  'packages/types',
  'packages/core',
  'packages/runtime',
  'packages/coverage',
  'packages/react',
  'packages/debug-overlay',
  'packages/native-islands',
  'packages/frameworks/angularjs',
  'packages/frameworks/next',
];

// Already JavaScript with hand-written declarations; there is nothing to compile, and running tsc
// over them would only produce a worse copy of what is already there.
const AS_IS = ['packages/chrome', 'packages/cli', 'packages/host', 'packages/lab'];

// A package that ships as authored AND has one compiled corner.
//
// `@motujs/chrome` is plain .mjs because the lagoon HOST reads it under bare node — that is the whole
// reason the package exists. Its React kit cannot be: it is .tsx, and its consumers are bundled
// applications, which do not reliably transform a raw .tsx sitting inside node_modules. So the
// subtree is compiled and exposed at `@motujs/chrome/react`, a subpath node never resolves, while the
// rest of the package stays exactly as node-readable as before.
const HYBRID = [{ dir: 'packages/chrome', src: 'src/react', out: 'dist/react' }];

/** Add the '.js' that Node's ESM resolver requires and the source deliberately omits. */
function addExtensions(dir) {
  let touched = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) { touched += addExtensions(p); continue; }
    if (!/\.(js|d\.ts)$/.test(entry.name)) continue;
    const src = readFileSync(p, 'utf8');
    const out = src.replace(
      /((?:from|import\(|export\s+\*\s+from)\s*['"])(\.\.?\/[^'"]*?)(['"])/g,
      (m, head, spec, tail) => {
        if (/\.(js|mjs|cjs|json|css)$/.test(spec)) return m;
        // A directory import means its index; Node will not find that on its own either.
        const asDir = resolve(dirname(p), spec);
        const target = existsSync(asDir) && statSync(asDir).isDirectory() ? `${spec}/index.js` : `${spec}.js`;
        touched++;
        return head + target + tail;
      },
    );
    if (out !== src) writeFileSync(p, out);
  }
  return touched;
}

function build(pkgDir, part) {
  const abs = resolve(ROOT, pkgDir);
  const name = JSON.parse(readFileSync(join(abs, 'package.json'), 'utf8')).name;
  const rootDir = part?.src ?? 'src';
  const outDir = part?.out ?? 'dist';
  rmSync(join(abs, outDir), { recursive: true, force: true });

  // Written here rather than committed as seven near-identical files. It is derived from the package
  // layout, so a package that changes shape does not also need someone to remember this.
  const cfg = join(abs, 'tsconfig.build.json');
  writeFileSync(cfg, JSON.stringify({
    extends: relative(abs, join(ROOT, 'tsconfig.base.json')).split('\\').join('/'),
    compilerOptions: {
      rootDir,
      outDir,
      declaration: true,
      declarationMap: true,
      sourceMap: true,
      composite: false,
      incremental: false,
      noEmit: false,
      types: [],
    },
    include: [`${rootDir}/**/*`],
  }, null, 2));

  try {
    execFileSync('node', [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', cfg], {
      cwd: abs, stdio: 'pipe', encoding: 'utf8',
    });
  } catch (err) {
    process.stdout.write(err.stdout || '');
    throw new Error(`${name}: tsc failed`);
  } finally {
    rmSync(cfg, { force: true });
  }

  const fixed = addExtensions(join(abs, outDir));
  const files = readdirSync(join(abs, outDir), { recursive: true }).filter((f) => String(f).endsWith('.js')).length;
  const label = part ? `${name} (${part.src})` : name;
  console.log(`  ✓ ${label.padEnd(26)} ${String(files).padStart(3)} js, ${String(fixed).padStart(3)} specifiers extended`);
}

console.log('building publishable packages');
// HYBRID FIRST. `@motujs/chrome/react` is a DEPENDENCY of the compiled packages — the lens and the
// review console both import the kit from it — and it resolves through `dist`, so building it last
// meant a change to its types could never compile in one pass: the compiled packages typechecked
// against the PREVIOUS build of it. Adding a seam to `MotuSeam` and using it in the same commit
// failed here, and the second run of an unchanged script succeeded, which is the signature of an
// ordering bug rather than a real error.
for (const part of HYBRID) build(part.dir, part);
for (const p of COMPILED) build(p);
for (const p of AS_IS) {
  const name = JSON.parse(readFileSync(resolve(ROOT, p, 'package.json'), 'utf8')).name;
  console.log(`  – ${name.padEnd(26)} ships as authored (already JavaScript)`);
}

// WHAT THE CLI READS FROM OUTSIDE ITS OWN PACKAGE, copied into it.
//
// In a checkout the CLI reads its agent skills from `.github/`, the host rules from
// `.github/host-rules.md`, and each host adapter's Vite contribution from `packages/frameworks/*/vite.mjs`
// — files beside it, not in it. A published `@motujs/cli` is only `packages/cli`, so installed from npm
// every one of those reads missed: `motu init` wrote a rules block telling the agent to load skills it
// had installed none of, and a Next lagoon lost its `next/*` stubs with no error at all (the adapter
// lookup returns `{}` when the file is absent). `vite` has no package of its own to ship in, so the
// CLI carrying them is the one place all three can live.
//
// `bundled/` is a BUILD OUTPUT (gitignored) and the checkout never reads it — see `frameworkFile` in
// packages/cli/src/lib/framework.mjs. `.github` is spelled `github` in it: a dot-directory in a tarball
// is one more thing a packer is entitled to drop.
const CLI_BUNDLED = resolve(ROOT, 'packages/cli/bundled');
const BUNDLE = [
  ['.github/agents', 'github/agents'],
  ['.github/prompts', 'github/prompts'],
  ['.github/host-rules.md', 'github/host-rules.md'],
  ['packages/frameworks/angularjs/vite.mjs', 'packages/frameworks/angularjs/vite.mjs'],
  ['packages/frameworks/next/vite.mjs', 'packages/frameworks/next/vite.mjs'],
  ['packages/frameworks/next/lagoon', 'packages/frameworks/next/lagoon'],
  ['packages/frameworks/vite/vite.mjs', 'packages/frameworks/vite/vite.mjs'],
];
rmSync(CLI_BUNDLED, { recursive: true, force: true });
for (const [from, to] of BUNDLE) {
  const src = resolve(ROOT, from);
  // Fail rather than ship a CLI with a hole in it: a missing source here is exactly the silent
  // absence this step exists to end.
  if (!existsSync(src)) throw new Error(`@motujs/cli bundle: ${from} does not exist`);
  mkdirSync(dirname(resolve(CLI_BUNDLED, to)), { recursive: true });
  cpSync(src, resolve(CLI_BUNDLED, to), { recursive: true });
}
console.log(`  ✓ ${'@motujs/cli (bundled)'.padEnd(26)} ${String(BUNDLE.length).padStart(3)} skill/adapter sources copied in`);
