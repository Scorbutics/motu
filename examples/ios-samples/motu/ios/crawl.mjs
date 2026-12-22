// Opens EVERY declared state of this lagoon (`motu lagoon states --json`) against the running renderer,
// and waits until each has settled. Run in CI while the renderer records (MOTU_RECORD): the published
// lagoon can then replay every state a person can open, not only those the checks happened to visit.
//
//   node crawl.mjs <lagoon.html>     the lagoon built WITHOUT a recording, so it asks the live renderer
//
// MOTU_RENDERER_URL=ws://127.0.0.1:<port> points the pages at a renderer on another port than 8787.
//
// Exits 1 when a state shows an error or never settles: what a person would see there is broken.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..', '..');
const require = createRequire(join(repo, 'packages', 'cli', 'package.json'));
const { chromium } = require('playwright');

const page = readFileSync(process.argv[2]);
const states = JSON.parse(execFileSync('node', [join(repo, 'packages/cli/src/cli.mjs'), 'lagoon', 'states', '--json'], { cwd: join(here, '..'), encoding: 'utf8' }));
const urls = [];
const collect = (v) => {
  if (Array.isArray(v)) v.forEach(collect);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (k === 'url' && typeof x === 'string' ? urls.push(x) : collect(x));
};
collect(states);

// Served from 127.0.0.1, the page's renderer is ws://127.0.0.1:8787: the one CI started.
const server = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(page); });
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const port = server.address().port;
// How long a state may take to settle before it counts as broken. A first render on a slow CI runner
// (the Linux engine drawing a probe of many controls) can take half a minute.
const settleMs = Number(process.env.MOTU_CRAWL_TIMEOUT) || 90_000;
// A screen (`?screen=`) launches a whole app on the Simulator first: twice that. hello-world settled
// past 90 s on the iPhone (capture 50741893023), game-2048 on the iPad (capture 50748798611).
// MOTU_CHROMIUM_PATH (as the CLI's own passes take it): a Chromium this machine already has, where the
// pinned Playwright's build is not installed.
const browser = await chromium.launch(process.env.MOTU_CHROMIUM_PATH ? { executablePath: process.env.MOTU_CHROMIUM_PATH } : {});
let failed = 0;
let leftOutStates = 0;
// MOTU_CRAWL_LEFT_OUT (the Linux recording's): excluded.json, the islands a host leaves out of its
// registry by design. A state whose every error is the renderer saying it has no such island (or root)
// is counted apart: scoring fails it at stage 1, as it should, but it is not the crawl's failure.
const leftOut = process.env.MOTU_CRAWL_LEFT_OUT
  ? new Set(JSON.parse(readFileSync(process.env.MOTU_CRAWL_LEFT_OUT, 'utf8')).islands ?? [])
  : null;
// MOTU_ONLY (the local loop's --only): only the states whose address it matches (a regular
// expression, any case).
const only = process.env.MOTU_ONLY ? new RegExp(process.env.MOTU_ONLY, 'i') : null;
for (const url of [...new Set(urls)].filter((u) => !only || only.test(decodeURIComponent(u)))) {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  if (process.env.MOTU_RENDERER_URL) await tab.addInitScript((u) => { window.__MOTU_NATIVE_SERVER__ = u; }, process.env.MOTU_RENDERER_URL);
  await tab.goto(`http://127.0.0.1:${port}${url}`);
  // Settled = every native island answered and none is pending, for a full second (a flow plays its steps).
  let verdict = await tab.waitForFunction(() => {
    const w = window;
    const islands = [...document.querySelectorAll('[data-motu-native-state]')];
    const busy = document.querySelector('[data-motu-pending]');
    const now = islands.length && !busy && islands.every((e) => e.dataset.motuNativeState !== 'pending')
      ? islands.map((e) => e.dataset.motuNativeState).join(',') : null;
    if (now !== w.__crawlLast) { w.__crawlLast = now; w.__crawlSince = Date.now(); return false; }
    return now && Date.now() - w.__crawlSince > 1000 ? now : false;
  }, null, { timeout: url.includes('screen=') ? 2 * settleMs : settleMs, polling: 250 }).then((h) => h.jsonValue(), () => 'never settled');
  let bad = /error|never/.test(verdict);
  if (bad && leftOut && !/never/.test(verdict)) {
    const errors = await tab.$$eval('[data-motu-native-state="error"]', (es) => es.map((e) => e.textContent ?? ''));
    // excluded.json names a root as `root <Target>` (prune-linux.mjs), an island by its bare target.
    const absent = errors.map((t) => {
      const m = /no (island|root) '([^']+)' in the lagoon host's registry/.exec(t);
      return m && (m[1] === 'root' ? `root ${m[2]}` : m[2]);
    });
    if (errors.length && absent.every((t) => t && leftOut.has(t))) { bad = false; leftOutStates++; verdict += ' (left out on this host: excluded.json)'; }
  }
  if (bad) failed++;
  console.log(`${bad ? '✗' : '✓'} ${url}  ${verdict}`);
  await tab.close();
}
await browser.close();
server.close();
console.log(`${urls.length - failed - leftOutStates}/${urls.length} state(s) rendered${leftOutStates ? `, ${leftOutStates} left out on this host` : ''}`);
process.exit(failed ? 1 : 0);
