#!/usr/bin/env node
// Record which classes a browser boot loads, for the boot class archive (patches/…/MotuBootClasses):
// stages, serves the build on its own port, boots each page mode with ?recordboot in a headless Chromium,
// writes the classes the sandbox loader defined without instrumenting — first-loaded first — to
// build/boot-classes.txt, and stages again so the archive is built from them.
//
// Re-run it when the app or the renderer changes much: a class the list lacks still loads, only slower.
// Needs a JDK on PATH (for stage.mjs).
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ANDROID = resolve(HERE, '..');
const REPO = resolve(HERE, '../../../../..');
const PORT = 8795;
// The pages a person opens: the app, the live view, and the islands mounted one by one.
const MODES = ['native&app', 'native&live', 'native'];

const stage = () => execFileSync('node', [join(HERE, 'stage.mjs')], { stdio: 'inherit' });
stage();
const server = spawn('node', [join(HERE, 'serve.mjs'), join(ANDROID, 'build/web'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.once('data', ok));
const names = new Set();
let browser;
try {
  // A CommonJS package: imported by path, its exports are the module's default.
  const pw = await import(createRequire(join(REPO, 'packages/cli/package.json')).resolve('playwright'));
  browser = await (pw.chromium ?? pw.default.chromium).launch({ headless: true });
  for (const mode of MODES) {
    const page = await browser.newPage();
    const before = names.size;
    page.on('console', (m) => {
      const t = m.text();
      const at = t.indexOf('MOTU_BOOTCLASSES ');
      if (at >= 0) for (const n of t.slice(at + 17).trim().split(/\s+/)) names.add(n);
    });
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${PORT}/?${mode}&recordboot`);
    await page.waitForFunction(() => window.nrp?.ready, null, { timeout: 400000, polling: 500 });
    await page.waitForTimeout(2500); // the recorder prints every second
    console.log(`?${mode}: ready in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${names.size - before} more classes (${names.size} in all)`);
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
if (!names.size) { console.error('no MOTU_BOOTCLASSES lines: did the page pass motu.recordBoot?'); process.exit(1); }
writeFileSync(join(ANDROID, 'build/boot-classes.txt'), [...names].join('\n') + '\n');
console.log(`wrote build/boot-classes.txt (${names.size} classes); staging with the archive`);
stage();
