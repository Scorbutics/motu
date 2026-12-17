// `motu codegen [manifest] [outDir]` — regenerates the typed @motujs/contract from a motu-manifest.json
// emitted by dev.motu:apt. Thin wrapper over packages/codegen/src/cli.mjs so contract regeneration is
// reachable from the one `motu` entry point, with the same defaults as `pnpm gen:contract`.
//
// `motu codegen --openapi <openapi.json> [--out <file>] [--overlay <file>] [--check]` — the same
// contract, derived from a backend's OpenAPI document instead (a Python or any REST backend), for
// `RestTransport`. Published with the CLI, unlike the Java path: it needs no checkout.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { paths, color } from '../lib/util.mjs';
import { generateOpenApiContract } from '../lib/openapi-contract.mjs';

function openApiCodegen(argv) {
  const docPath = resolve(String(argv.openapi));
  if (!existsSync(docPath)) {
    console.error(color.red(`✗ OpenAPI document not found: ${docPath}`));
    process.exit(2);
  }
  const out = resolve(argv.out ? String(argv.out) : resolve(paths.contractSrcDir, 'index.ts'));
  let doc;
  let overlay = {};
  try {
    doc = JSON.parse(readFileSync(docPath, 'utf8'));
    if (argv.overlay) overlay = JSON.parse(readFileSync(resolve(String(argv.overlay)), 'utf8'));
  } catch (err) {
    console.error(color.red(`✗ could not read: ${String(err.message).split('\n')[0]}`));
    process.exit(2);
  }
  let result;
  try {
    result = generateOpenApiContract(doc, overlay, { source: relative(dirname(out), docPath) || docPath });
  } catch (err) {
    console.error(color.red(`✗ ${err.message}`));
    process.exit(1);
  }
  const { text, report } = result;

  if (argv.check) {
    // For CI: the committed contract must be what the current document generates.
    const current = existsSync(out) ? readFileSync(out, 'utf8') : null;
    if (current !== text) {
      console.error(color.red(`✗ ${out} is stale — regenerate with motu codegen --openapi ${argv.openapi}`));
      process.exit(1);
    }
    console.log(color.green(`✓ ${out} matches ${argv.openapi}`));
    return;
  }

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`motu codegen: wrote ${out} (${report.services.length} service(s), ${report.operations} operation(s))`);
  if (report.untyped.length) {
    console.log(
      color.yellow(`! ${report.untyped.length} of ${report.operations} operation(s) declare no response schema and return unknown`),
    );
    console.log(color.dim('  declare a response model in the backend, or map the operation to an existing type in --overlay:'));
    for (const u of report.untyped.slice(0, 10)) console.log(color.dim(`    ${u}`));
    if (report.untyped.length > 10) console.log(color.dim(`    … and ${report.untyped.length - 10} more`));
  }
}

export async function codegenCommand(argv) {
  if (argv.openapi) return openApiCodegen(argv);
  const manifest = argv._[0] || paths.defaultManifest;
  const outDir = argv._[1] || paths.contractSrcDir;

  if (!existsSync(manifest)) {
    console.error(color.red(`✗ manifest not found: ${manifest}`));
    console.error(color.dim('  build the backend so dev.motu:apt emits motu-manifest.json, or pass an explicit path.'));
    process.exit(1);
  }

  // @motujs/codegen is NOT published: it serves the reference ocean's Java manifest and lives only in
  // the checkout. Installed from npm, spawning the path below would die with node's own
  // MODULE_NOT_FOUND naming `node_modules/@motujs/codegen/src/cli.mjs`, which reads as a broken
  // install rather than as a command that needs a checkout.
  if (!existsSync(paths.codegenCli)) {
    console.error(color.red('✗ motu codegen needs a motu checkout — @motujs/codegen is not published to npm.'));
    console.error(color.dim('  clone the motu repository and run it from there, or set MOTU_ROOT=<checkout>.'));
    process.exit(2);
  }
  const res = spawnSync(process.execPath, [paths.codegenCli, manifest, outDir], { stdio: 'inherit' });
  process.exit(res.status ?? 0);
}
