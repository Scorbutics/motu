// motu lagoon crawl — open EVERY declared state of this lagoon (`motu lagoon states`) against the running
// renderer, and wait until each has settled.
//
// The checks visit only the states they assert. Run this while the renderer records (MOTU_RECORD) and
// the recording holds every state a person can open, so a lagoon published from it
// (`motu lagoon publish --native-recorded <file>`) replays them all with no renderer anywhere. Any
// platform's renderer: they all speak NRP and all record the same lines.
//
//   motu lagoon crawl [--page <lagoon.html>] [--timeout <s>] [--json]
//
// --page: a lagoon built WITHOUT a recording (`motu lagoon publish --out … --no-native-recorded`), so it
// asks the live renderer; without it, one is built. A page that CARRIES a recording (`--native-recorded`)
// is crawled with no renderer: every state must replay from it. MOTU_RENDERER_PORT: the renderer's port.
//
// Exit 0: every state settled · 1: a state shows an error or never settles (what a person would see
// there is broken) · 2: could not run (no renderer, no browser).
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { color } from '../lib/util.mjs';

const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url));

/** Every `url` in `motu lagoon states --json`, once each, in the order listed. */
export function stateUrls(states) {
  const urls = [];
  const collect = (v) => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (k === 'url' && typeof x === 'string' ? urls.push(x) : collect(x));
  };
  collect(states);
  return [...new Set(urls)];
}

export async function lagoonCrawlCommand(argv) {
  const json = argv.json === true;
  const cannot = (why) => {
    if (json) console.log(JSON.stringify({ ok: false, inconclusive: true, reason: why }, null, 2));
    else console.log(`${color.yellow(color.bold('INCONCLUSIVE'))}  ${why}\n${color.dim('  the environment, not the project: retry once it is there, do not repair')}`);
    return 2;
  };
  const given = typeof argv.page === 'string' ? readFileSync(resolve(process.cwd(), argv.page)) : null;
  // A page that CARRIES a recording answers from it: crawling it proves the published lagoon replays
  // every declared state, and needs no renderer.
  const recorded = given?.includes('__MOTU_NATIVE_RECORDED__') ?? false;
  const { declaredRenderer, listening, PORT } = await import('./renderer.mjs');
  if (!recorded && declaredRenderer() && !(await listening())) return cannot(`no renderer answers on this computer's port ${PORT} — start this project's (motu renderer), then crawl`);

  const run = (args) => execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', maxBuffer: 256 << 20 });
  const urls = stateUrls(JSON.parse(run(['lagoon', 'states', '--json'])));
  if (!urls.length) return cannot('this lagoon declares no state to open (motu lagoon states lists none)');

  let dir = null;
  let page;
  if (given) page = given;
  else {
    dir = mkdtempSync(join(tmpdir(), 'motu-crawl-'));
    const out = join(dir, 'lagoon.html');
    if (!json) console.log(color.dim('building the lagoon (it asks the live renderer)…'));
    run(['lagoon', 'publish', '--out', out, '--no-native-recorded', '--json']);
    page = readFileSync(out);
  }

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    return cannot('Playwright is not installed (npx playwright install chromium)');
  }
  // Served from 127.0.0.1: the page's renderer is this computer's, on PORT (the build baked it in).
  const server = createServer((_, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(page); });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const port = server.address().port;
  // How long a state may take to settle before it counts as broken: a first render on a slow runner can
  // take half a minute.
  const settleMs = (Number(argv.timeout) || 90) * 1000;
  let browser;
  try {
    browser = await chromium.launch();
  } catch (e) {
    server.close();
    return cannot(`the browser did not start: ${e.message.split('\n')[0]}`);
  }
  const results = [];
  try {
    for (const url of urls) {
      const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await tab.goto(`http://127.0.0.1:${port}${url}`);
      // Settled = every native island answered and none is pending, for a full second (a flow plays its steps).
      const verdict = await tab.waitForFunction(() => {
        const w = window;
        const st = w.__motuLagoonState;
        // A name that resolves to nothing is refused by the page: broken, not slow.
        if (st && st.ok === false) return `error: ${st.error ?? 'the page refused this state'}`;
        const islands = [...document.querySelectorAll('[data-motu-native-state]')];
        // A state with no native island at all (a web island's scenario): settled once the page says so.
        w.__crawlStart ??= Date.now();
        if (!islands.length && st?.ok && Date.now() - w.__crawlStart > 3000) return 'no native island';
        const busy = document.querySelector('[data-motu-pending]');
        const now = islands.length && !busy && islands.every((e) => e.dataset.motuNativeState !== 'pending')
          ? islands.map((e) => e.dataset.motuNativeState).join(',') : null;
        if (now !== w.__crawlLast) { w.__crawlLast = now; w.__crawlSince = Date.now(); return false; }
        return now && Date.now() - w.__crawlSince > 1000 ? now : false;
      }, null, { timeout: settleMs, polling: 250 }).then((h) => h.jsonValue(), () => 'never settled');
      const ok = !/error|never/.test(verdict);
      results.push({ url, ok, verdict });
      if (!json) console.log(`${ok ? color.green('✓') : color.red('✗')} ${url}  ${color.dim(verdict)}`);
      await tab.close();
    }
  } finally {
    await browser.close();
    server.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r.ok).length;
  if (json) console.log(JSON.stringify({ ok: !failed, states: results }, null, 2));
  else console.log(`${failed ? color.red(color.bold('FAIL')) : color.green(color.bold('PASS'))}  ${urls.length - failed}/${urls.length} state(s) rendered`);
  return failed ? 1 : 0;
}
