// Which renderer a page takes by default, and that it is always one the page offers (the bezel's list shows it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedApp, renderer, renderers, rendererUrl } from '../dist/renderers.js';

const page = (globals, stored = {}) => {
  delete globalThis.__MOTU_NATIVE_URL__;
  delete globalThis.__MOTU_NATIVE_SERVER__;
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

test('with both, the server unless the person chose the browser', () => {
  const both = { __MOTU_NATIVE_URL__: BROWSER, __MOTU_NATIVE_SERVER__: 'wss://host.example/r' };
  page(both);
  assert.equal(renderer(), 'server');
  page(both, { choice: 'browser' });
  assert.equal(renderer(), 'browser');
});

test('with neither, the renderer on the host that served the page', () => {
  page({});
  assert.equal(renderer(), 'server');
});

test('an app with no applicationId asks the hub for itself by its project name, and is held to no renderer', () => {
  page({ location: { hostname: 'localhost', protocol: 'http:' }, __MOTU_NATIVE_HUB_APP__: 'my-ios-app' });
  assert.equal(rendererUrl(), 'ws://localhost:8787/?app=my-ios-app');
  assert.equal(expectedApp(), undefined);
  delete globalThis.__MOTU_NATIVE_HUB_APP__;
});
