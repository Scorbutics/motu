// The lab's page is one file served as it is: what it is given must reach it, and it must name no product.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LAB_HEADERS, LAB_HEADERS_HERE, labPage } from '../src/lab.mjs';

const page = labPage({ at: '/x/', secret: '</script>$&', until: 5 });

test('every placeholder is filled, and what is given cannot end the script', () => {
  assert.doesNotMatch(page, /__MOTU_/);
  assert.match(page, /"at":"\/x\/"/);
  assert.equal(page.match(/<\/script>/g).length, 1);
  assert.ok(page.includes('$&'), 'a secret is not read as a replacement pattern');
  new Function(page.slice(page.indexOf('<script>') + 8, page.lastIndexOf('</script>')));
});

test('its colours are the tokens, each one defined', () => {
  const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));
  const defined = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  const own = readFileSync(new URL('../src/lab.html', import.meta.url), 'utf8');
  for (const [, name] of own.matchAll(/var\((--[\w-]+)/g)) assert.ok(defined.has(name), `${name} is used and never defined`);
});

test('it loads nothing: its own policy would refuse it', () => {
  assert.match(LAB_HEADERS['content-security-policy'], /default-src 'none'/);
  assert.doesNotMatch(page, /<(link|img)\b|<iframe[^>]* src|<script src|url\(['"]?http|@import/);
  assert.doesNotMatch(LAB_HEADERS['content-security-policy'], /frame-src/, 'a tethered page frames nothing');
  assert.match(LAB_HEADERS_HERE['content-security-policy'], /default-src 'none'.*; frame-src http:\/\/localhost:\* http:\/\/\*\.localhost:\* http:\/\/127\.0\.0\.1:\*$/, 'at home, this computer only');
});

test('every element its script asks for is in the page', () => {
  const ids = new Set([...page.matchAll(/ id="([\w-]+)"/g)].map((m) => m[1]));
  for (const [, id] of page.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(ids.has(id), `no element has the id ${id}`);
});
