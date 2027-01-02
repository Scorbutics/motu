// Which renderer a page takes by default, and that it is always one the page offers (the bezel's list shows it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { answers, chooseGpu, expectedApp, gpu, mayLookLocally, nativeCodeNotice, renderer, renderers, rendererUrl } from '../dist/renderers.js';

const page = (globals, stored = {}) => {
  delete globalThis.__MOTU_NATIVE_URL__;
  delete globalThis.__MOTU_NATIVE_SERVER__;
  delete globalThis.__MOTU_SEALED__;
  delete globalThis.__MOTU_TETHERED__;
  delete globalThis.__MOTU_NATIVE_LIBRARIES__;
  Object.assign(globalThis, globals);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => stored.choice ?? null } });
};
const BROWSER = 'https://host.example/snap/web/index.html?bridge';

test('a lagoon with only the in-browser renderer takes it, whatever another lagoon kept', () => {
  for (const choice of [undefined, 'server', 'browser']) {
    page({ __MOTU_NATIVE_URL__: BROWSER }, { choice });
    assert.equal(renderer(), 'browser');
    assert.ok(renderers()[renderer()]);
    assert.equal(rendererUrl(), BROWSER);
  }
});

test('with both, this browser unless the person chose the server', () => {
  const both = { __MOTU_NATIVE_URL__: BROWSER, __MOTU_NATIVE_SERVER__: 'wss://host.example/r' };
  page(both);
  assert.equal(renderer(), 'browser');
  page(both, { choice: 'server' });
  assert.equal(renderer(), 'server');
});

test('with neither, the renderer on the host that served the page', () => {
  page({});
  assert.equal(renderer(), 'server');
});

const HOST = { location: { hostname: 'host.example', host: 'host.example', protocol: 'https:' } };

test('a sealed page names no renderer process and looks for none, whatever is on it', () => {
  page({ ...HOST, __MOTU_SEALED__: true, __MOTU_NATIVE_SERVER__: '/__motu_renderer' }, { choice: 'server' });
  assert.equal(renderers().server, undefined);
  assert.equal(rendererUrl(), 'sealed:');
  page({ ...HOST, __MOTU_SEALED__: true, __MOTU_NATIVE_URL__: 'wss://host.example/r' });
  assert.equal(renderers().server, undefined);
  page({ ...HOST, __MOTU_SEALED__: true, __MOTU_NATIVE_URL__: BROWSER, __MOTU_NATIVE_SERVER__: '/__motu_renderer' }, { choice: 'server' });
  assert.equal(rendererUrl(), BROWSER);
});

test('a sealed page offers no renderer on the viewer\'s computer, even one they chose on another lagoon', () => {
  const both = { __MOTU_NATIVE_URL__: BROWSER, __MOTU_NATIVE_SERVER__: 'wss://host.example/r' };
  page({ ...HOST, ...both, __MOTU_SEALED__: true }, { choice: 'local' });
  assert.equal(renderers().local, undefined);
  assert.equal(renderer(), 'browser');
  assert.equal(rendererUrl(), BROWSER);
  page({ ...HOST, ...both }, { choice: 'local' }); // served from the project, it still is
  assert.equal(renderer(), 'local');
});

test('a tethered page has the machine it is tethered to, and nothing else', () => {
  page({ ...HOST, __MOTU_SEALED__: true, __MOTU_NATIVE_URL__: BROWSER, __MOTU_TETHERED__: '/a/b/tethered/all/__motu_renderer' }, { choice: 'browser' });
  assert.equal(renderer(), 'server');
  assert.deepEqual(Object.keys(renderers()), ['server']);
  assert.match(rendererUrl(), /^wss:\/\/host\.example\/a\/b\/tethered\/all\/__motu_renderer/);
});

test('an app with no applicationId asks the hub for itself by its project name, and is held to no renderer', () => {
  page({ location: { hostname: 'localhost', protocol: 'http:' }, __MOTU_NATIVE_HUB_APP__: 'my-ios-app' });
  assert.equal(rendererUrl(), 'ws://localhost:8787/?app=my-ios-app');
  assert.equal(expectedApp(), undefined);
  delete globalThis.__MOTU_NATIVE_HUB_APP__;
});

test('the in-browser renderer draws on the GPU unless the person turned it off; a renderer process is not told', () => {
  const stored = {};
  let reloads = 0;
  const both = { __MOTU_NATIVE_URL__: BROWSER, __MOTU_NATIVE_SERVER__: 'wss://host.example/r' };
  page({ ...both, location: { reload: () => { reloads++; } } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k) => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; }, removeItem: (k) => { delete stored[k]; } } });
  stored['motu.native.renderer'] = 'browser';
  assert.equal(gpu(), true);
  assert.equal(rendererUrl(), BROWSER);
  chooseGpu(false);
  assert.equal(gpu(), false);
  assert.equal(new URL(rendererUrl()).searchParams.has('cpu'), true);
  assert.equal(new URL(rendererUrl()).searchParams.has('bridge'), true);
  stored['motu.native.renderer'] = 'server';
  assert.ok(!/cpu/.test(rendererUrl()));
  stored['motu.native.renderer'] = 'browser';
  chooseGpu(true);
  assert.equal(rendererUrl(), BROWSER);
  assert.equal(reloads, 2);
});

test('a renderer answers when something listens there, and is asked without a WebSocket', async () => {
  let status = 404;
  const asked = [];
  const s = createServer((req, res) => { asked.push([req.method, req.headers.upgrade]); res.writeHead(status).end(); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const at = `127.0.0.1:${s.address().port}`;
  try {
    // This page's own host: a hub says 404 to plain HTTP, the host's proxy 502 when nobody is behind it.
    page({ location: { origin: `http://${at}`, hostname: '127.0.0.1' } });
    assert.equal(await answers(`ws://${at}/__motu_renderer?app=a`), true);
    status = 502;
    assert.equal(await answers(`ws://${at}/__motu_renderer?app=a`), false);
    assert.deepEqual(asked, [['GET', undefined], ['GET', undefined]]);
  } finally {
    await new Promise((r) => { s.close(r); s.closeAllConnections(); });
  }
  page({ location: { origin: 'https://host.example', hostname: 'host.example' } });
  assert.equal(await answers(`ws://${at}/`), false);
});

test('this computer is looked at only when the browser would not ask the person', async () => {
  const permissions = (states) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { permissions: {
    query: async ({ name }) => { if (!(name in states)) throw new TypeError(name); return { state: states[name] }; } } } });
  page({ location: { hostname: 'localhost' } });
  assert.equal(await mayLookLocally(), true);
  page({ location: { hostname: 'host.example' } });
  for (const [states, may] of [[{}, false], [{ 'local-network-access': 'prompt' }, false], [{ 'local-network-access': 'granted' }, true],
    [{ 'loopback-network': 'denied', 'local-network-access': 'granted' }, false]]) {
    permissions(states);
    assert.equal(await mayLookLocally(), may, JSON.stringify(states));
  }
});

test('the native code of an app is spoken of in the browser that translates it or does without it, nowhere else', () => {
  const libraries = (translated, notRun) => ({ __MOTU_NATIVE_LIBRARIES__: { translated, notRun } });
  page({ __MOTU_NATIVE_URL__: BROWSER });
  assert.equal(nativeCodeNotice(), null);
  page({ __MOTU_NATIVE_URL__: BROWSER, ...libraries([], []) });
  assert.equal(nativeCodeNotice(), null);
  page({ __MOTU_NATIVE_URL__: BROWSER, ...libraries(['liba.so'], []) });
  assert.match(nativeCodeNotice(), /translated.*\(liba\.so\)/);
  assert.doesNotMatch(nativeCodeNotice(), /do not run/);
  page({ __MOTU_NATIVE_URL__: BROWSER, ...libraries(['liba.so'], ['libb.so']) });
  assert.match(nativeCodeNotice(), /translated.*\(liba\.so\).*do not run.*\(libb\.so\)/);
  page({ __MOTU_NATIVE_URL__: BROWSER, __MOTU_NATIVE_SERVER__: 'wss://host.example/r', ...libraries(['liba.so'], []) }, { choice: 'server' });
  assert.equal(nativeCodeNotice(), null, 'a renderer process loads the real library');
});
