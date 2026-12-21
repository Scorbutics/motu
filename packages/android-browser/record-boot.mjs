#!/usr/bin/env node
// Record which classes a browser boot loads, for the boot class archive (patches/…/MotuBootClasses):
// stages, serves the build on its own port, boots each page mode with ?recordboot in a headless Chromium,
// writes the classes the sandbox loader defined without instrumenting — first-loaded first — to
// build/boot-classes.txt, and stages again so the archive is built from them.
//
// Then, with the archive staged, it boots each mode again as a page normally does (?nopreload: no ranges
// preloaded yet) and records the byte ranges the JVM reads from each jar — build/boot-ranges.json, keyed
// by the jar's name and content hash, for CheerpJ's preload (stage.mjs) — and stages once more.
//
// Re-run it when the app or the renderer changes much: a class the list lacks still loads, only slower;
// a jar whose ranges were not recorded is read as it was, 128 KB at a time.
// Needs a JDK on PATH (for stage.mjs).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// The app recorded, as stage.mjs takes it: MOTU_APP_ROOT names another app using this renderer, whose
// own motu/android holds its build/web and its recordings. Unset, this folder's app.
if (!process.env.MOTU_APP_ROOT) { console.error('record-boot.mjs: set MOTU_APP_ROOT to the app (its Gradle root)'); process.exit(2); }
const APP_MOTU = resolve(process.env.MOTU_APP_ROOT, 'motu/android');
const REPO = resolve(HERE, '../..');
const PORT = 8795;
// The pages a person opens: the app, the live view, and the islands mounted one by one.
const MODES = ['native&app', 'native&live', 'native'];

const stage = () => execFileSync('node', [join(HERE, 'stage.mjs')], { stdio: 'inherit' });
stage();
const server = spawn('node', [join(HERE, 'serve.mjs'), join(APP_MOTU, 'build/web'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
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
writeFileSync(join(APP_MOTU, 'build/boot-classes.txt'), [...names].join('\n') + '\n');
console.log(`wrote build/boot-classes.txt (${names.size} classes); staging with the archive`);
stage();

// ---- The ranges. The served path of each jar → its name and content hash (the hash is in the path).
const WEB = join(APP_MOTU, 'build/web');
const cp = JSON.parse(readFileSync(join(WEB, 'classpath.json'), 'utf8'));
const jars = new Map();
for (const p of cp.classpath) jars.set(p.replace(/^\/app/, ''), { name: p.split('/').pop(), sha: p.match(/\/h\/([0-9a-f]+)\//)[1] });
const allFile = join(WEB, cp.androidAll.replace(/^\/app\//, ''));
jars.set(cp.androidAll.replace(/^\/app/, ''), { name: allFile.split('/').pop(), sha: createHash('sha256').update(readFileSync(allFile)).digest('hex').slice(0, 16) });
const read = new Map(); // name -> { sha, spans: [[start, end)] }
const server2 = spawn('node', [join(HERE, 'serve.mjs'), WEB, String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server2.stdout.once('data', ok));
let browser2;
try {
  const pw = await import(createRequire(join(REPO, 'packages/cli/package.json')).resolve('playwright'));
  browser2 = await (pw.chromium ?? pw.default.chromium).launch({ headless: true });
  for (const mode of MODES) {
    const ctx = await browser2.newContext(); // a cold cache: every range a first visit reads
    const page = await ctx.newPage();
    page.on('request', (r) => {
      const jar = jars.get(decodeURIComponent(new URL(r.url()).pathname));
      const m = /bytes=(\d+)-(\d+)/.exec(r.headers()['range'] ?? '');
      if (!jar || !m) return;
      const e = read.get(jar.name) ?? { sha: jar.sha, spans: [] };
      e.spans.push([+m[1], +m[2] + 1]);
      read.set(jar.name, e);
    });
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${PORT}/?${mode}&nopreload`);
    await page.waitForFunction(() => window.nrp?.ready, null, { timeout: 400000, polling: 500 });
    console.log(`?${mode}: ranges after ${((Date.now() - t0) / 1000).toFixed(1)} s, ${read.size} jars read so far`);
    await ctx.close();
  }
} finally {
  await browser2?.close();
  server2.kill();
}
const ranges = {};
for (const [name, { sha, spans }] of read) {
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  ranges[name] = { sha, ranges: merged.flat() };
}
writeFileSync(join(APP_MOTU, 'build/boot-ranges.json'), JSON.stringify(ranges, null, 1));
const total = Object.values(ranges).reduce((n, { ranges: r }) => n + r.reduce((m, v, i) => m + (i % 2 ? v - r[i - 1] : 0), 0), 0);
console.log(`wrote build/boot-ranges.json (${read.size} jars, ${(total / 1e6).toFixed(1)} MB); staging with them`);
stage();
