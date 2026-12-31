// What a product's server answers for its screen in the lab's page (adapters/web).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { createRequire } from 'node:module';
const { answerScreen, letFrame, serveScreens } = createRequire(import.meta.url)('../adapters/web/motu_lab_screen.cjs');

const serve = async (t, handler) => {
  const s = createServer(handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.close(); s.closeAllConnections(); });
  return `http://127.0.0.1:${s.address().port}/`;
};

test('the address of a screen: a page for a browser, where it is now for that page', async (t) => {
  const screen = { at: '/orders/1?tab=a', storage: { token: '</script>x' } };
  const url = await serve(t, (req, res) => answerScreen(req, res, screen));
  assert.deepEqual(await (await fetch(url, { headers: { accept: 'application/json' } })).json(), screen);
  const page = await (await fetch(url)).text();
  assert.equal(page.match(/<\/script>/g).length, 1, 'what is stored cannot end the script');
  new Function(page.slice(page.indexOf('<script>') + 8, page.lastIndexOf('</script>')));
});

test('the refusal to be framed is lifted for this computer only, however the headers were given', async (t) => {
  const CSP = "default-src 'self'; frame-ancestors 'none'; base-uri 'self'";
  const url = await serve(t, (req, res) => {
    letFrame(res);
    const h = { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP, 'x-kept': 'yes' };
    if (req.url === '/given') return res.writeHead(201, h).end('ok');
    if (req.url === '/message') return res.writeHead(201, 'Made', h).end('ok');
    for (const [k, v] of Object.entries(h)) res.setHeader(k, v);
    res.statusCode = 201;
    return res.end('ok');
  });
  for (const path of ['', 'given', 'message']) {
    const { status, headers } = await fetch(url + path);
    assert.equal(status, 201, path);
    assert.equal(headers.get('x-frame-options'), null, path);
    assert.equal(headers.get('content-security-policy'), "default-src 'self'; frame-ancestors 'self' http://127.0.0.1:* http://localhost:*; base-uri 'self'", path);
    assert.equal(headers.get('x-kept'), 'yes', path);
  }
});

test('a server given only the address of the lab: its screens, and its other pages framed', async (t) => {
  const http = { Server: class extends Server {} }; // not this process's own servers
  http.Server.prototype.emit = Server.prototype.emit;
  const lab = await serve(t, (req, res) => (req.url === '/admin' ? res.end(JSON.stringify({ at: '/orders', storage: {} })) : res.writeHead(404).end()));
  serveScreens(lab, http);
  const site = new http.Server((req, res) => { res.setHeader('X-Frame-Options', 'DENY'); res.end('the site'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  t.after(() => { site.close(); site.closeAllConnections(); });
  const url = `http://127.0.0.1:${site.address().port}/`;
  const json = { headers: { accept: 'application/json' } };
  assert.deepEqual(await (await fetch(`${url}__lab/admin?project=1`, json)).json(), { at: '/orders', storage: {} });
  const none = await fetch(`${url}__lab/other`, json);
  assert.deepEqual([none.status, /no "other" now/.test(await none.text())], [503, true]);
  const page = await fetch(url);
  assert.deepEqual([await page.text(), page.headers.get('x-frame-options')], ['the site', null]);
});
