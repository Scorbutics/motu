// THE SHELL'S ADDRESS IS THE FRAME'S — in a real browser.
//
// A hosted lagoon is two documents: the shell (`/<repo>/<ref>/<slug>`, rail and dock) and the lagoon
// in a frame at `…/__motu_frame`. The lagoon writes what it shows into ITS OWN address with
// replaceState, which moves nothing out here — so the bar kept naming the page you arrived on while
// you clicked through screens, and the app's shell (host-app `railMembers`, a bare frameHref) did not
// even pass the query it was opened with into the frame, so a link naming a state opened the default.
//
// THE LAGOON IS A STUB with the one seam the shell reads (`__motuLagoonControl.subscribe`) and an
// address it rewrites itself — the shell is under test, not the gallery. Served two ways: the app's
// shape (bare frameHref) and the node host's (which already carries the query for the opened lagoon).
// Skips without chromium, like lagoon-gallery.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { lagoonPage } from '../../host/src/views.mjs';

const STUB = `<!doctype html><html><body><h1>stub lagoon</h1><script>
var subs = [];
window.__motuLagoonControl = {
  subscribe: function (f) { subs.push(f); return function () { subs = subs.filter(function (g) { return g !== f; }); }; },
  current: function () { return { region: 'x' }; },
  regions: function () { return []; },
};
window.subscribed = function () { return subs.length > 0; };
window.moveTo = function (q) { var u = new URL(location.href); u.search = q; history.replaceState(null, '', u); subs.forEach(function (f) { f(); }); };
</script></body></html>`;

/** `withQuery`: the node host's shape, where the opened lagoon's href already carries the page's query. */
function serve(withQuery) {
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.endsWith('/__motu_frame')) {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(STUB);
    }
    if (u.pathname === '/acme/one/latest/all') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(lagoonPage({
        docTitle: 'acme/one/all', live: true, focus: 0,
        members: [
          { repo: 'acme/one', slug: 'all', title: 'One', frameHref: '/acme/one/latest/all/__motu_frame' + (withQuery ? u.search : '') },
          { repo: 'acme/two', slug: 'all', title: 'Two', frameHref: '/acme/two/latest/all/__motu_frame' },
        ],
      }));
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

let chromium = null;
let unavailable = null;
try {
  ({ chromium } = await import('playwright'));
} catch (err) {
  unavailable = `playwright is not installed here (${err.message})`;
}

async function open(t, withQuery, path) {
  if (unavailable) {
    t.skip(unavailable);
    return null;
  }
  const server = await serve(withQuery);
  let browser;
  try {
    browser = await chromium.launch();
  } catch (err) {
    server.close();
    t.skip(`chromium could not launch: ${err.message}`);
    return null;
  }
  t.after(async () => {
    await browser.close().catch(() => {});
    server.close();
  });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}${path}`);
  await page.waitForFunction(() => {
    const f = document.querySelector('#stage iframe');
    try { return !!f?.contentWindow?.subscribed?.(); } catch { return false; }
  }, null, { timeout: 15000 });
  return page;
}

const bar = (page) => page.evaluate(() => location.pathname + location.search);
const frameAt = (page) => page.evaluate(() => {
  const w = document.querySelector('#stage iframe').contentWindow;
  return w.location.pathname + w.location.search;
});
/**
 * Move the lagoon's own address, and wait for the bar to say `expected` — eventually, not at once: the
 * shell subscribes on a poll and defers a tick, and the dock subscribes to the same surface, so no
 * "is anyone listening" signal from the stub can say the SHELL is. Asserted after, with the real value.
 */
const moveFrame = async (page, q, expected) => {
  await page.evaluate((s) => document.querySelector('#stage iframe').contentWindow.moveTo(s), q);
  await page.waitForFunction((e) => location.pathname + location.search === e, expected, { timeout: 3000 }).catch(() => {});
  assert.equal(await bar(page), expected);
};

for (const withQuery of [false, true]) {
  const shape = withQuery ? 'the node host' : 'the app';
  test(`${shape}: the query the shell was opened with reaches the frame, once and without the share token`, { timeout: 60000 }, async (t) => {
    const page = await open(t, withQuery, '/acme/one/latest/all?screen=directory-fiche&path=%2Fm%2F42' + (withQuery ? '' : '&k=secret'));
    if (!page) return;
    assert.equal(await frameAt(page), '/acme/one/latest/all/__motu_frame?screen=directory-fiche&path=%2Fm%2F42');
    assert.equal(await bar(page), '/acme/one/latest/all?screen=directory-fiche&path=%2Fm%2F42');
  });

  test(`${shape}: the bar follows the lagoon through screens, a reload, and the rail`, { timeout: 60000 }, async (t) => {
    const page = await open(t, withQuery, '/acme/one/latest/all');
    if (!page) return;
    await moveFrame(page, '?screen=club', '/acme/one/latest/all?screen=club');
    await moveFrame(page, '?screen=directory&world=w', '/acme/one/latest/all?screen=directory&world=w');
    // A reload is a new document with a new control surface; the shell must follow that one too.
    // The old document is MARKED: it goes on answering until the new one commits, and a move sent to
    // it is a move nobody will see.
    await page.evaluate(() => {
      const w = document.querySelector('#stage iframe').contentWindow;
      w.__old = true;
      w.location.reload();
    });
    await page.waitForFunction(() => {
      const w = document.querySelector('#stage iframe').contentWindow;
      return !w.__old && !!w.subscribed?.();
    }, null, { timeout: 15000 });
    await moveFrame(page, '?region=fiche&flow=y', '/acme/one/latest/all?region=fiche&flow=y');
    // Another lagoon in the rail, then back: each keeps its own state, and the bar names the one on view.
    await page.click('button.member[data-i="1"]');
    assert.equal(await bar(page), '/acme/two/latest/all');
    await page.click('button.member[data-i="0"]');
    assert.equal(await bar(page), '/acme/one/latest/all?region=fiche&flow=y');
  });
}
