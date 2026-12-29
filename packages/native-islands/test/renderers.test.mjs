// Which renderer a page takes by default, and that it is always one the page offers (the bezel's list shows it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseGpu, expectedApp, gpu, renderer, renderers, rendererUrl } from '../dist/renderers.js';

const page = (globals, stored = {}) => {
  delete globalThis.__MOTU_NATIVE_URL__;
  delete globalThis.__MOTU_NATIVE_SERVER__;
  delete globalThis.__MOTU_SEALED__;
  delete globalThis.__MOTU_TETHERED__;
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
