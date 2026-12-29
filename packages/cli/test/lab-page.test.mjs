// The lab's page in a browser, over canned readings: its addresses are links wherever it is served, and what
// changed is lit, a state entered again included. Skips without chromium, like lagoon-gallery.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { labPage } from '@motujs/chrome/lab';

const URL_1 = 'http://localhost:3011/projects/1', URL_2 = 'http://localhost:3011/projects/2';

const BANK = 'POST bank.test/pay', POST = 'POST mail.test/send';

test('addresses are links, and what changed between two runs is lit line by line', async (t) => {
  let browser;
  try { browser = await (await import('playwright')).chromium.launch(); } catch (e) { return t.skip(`no chromium: ${e.message.split('\n')[0]}`); }
  let facts = { address: URL_1, files: ['a.pdf', 'b.pdf'], count: 0, 'bank.mood': 'kind', 'lag.s': 1 };
  const next = [{ ...facts, address: URL_2, files: ['a.pdf', 'c.pdf'] }, { ...facts, address: URL_2, files: ['a.pdf', 'c.pdf'], count: 1 }];
  const manifest = { product: 'shop', states: { cart: { params: {}, note: 'one book in it' } }, actions: { pay: { params: {} }, mood: { params: { is: ['kind', 'cross'] }, calls: [BANK], setting: 'bank.mood' }, lag: { params: { s: 'number' }, calls: [BANK, POST], setting: 'lag.s' } }, facts: {}, capabilities: [], world: { Bank: { is: 'mocked', note: 'says yes', calls: [BANK] }, Mail: { is: 'mocked', calls: [POST] }, Site: { is: 'real' } } };
  const server = createServer((req, res) => {
    if (req.url === '/') return res.setHeader('content-type', 'text/html; charset=utf-8').end(labPage({ at: '/', secret: 's', until: Date.now() + 6e5 }));
    if (req.url === '/act') { facts = next.shift() ?? facts; return res.end('{"ok":true}'); }
    res.end(JSON.stringify({ machine: 'box', manifest, flows: [], health: [{ name: 'site', url: 'http://localhost:3011/', ok: true }], facts: Object.fromEntries(Object.entries(facts).map(([k, value]) => [k, { value }])) }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const row = (name) => page.locator('.fact', { has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
    const lit = () => page.locator('.fact.moved strong').allTextContents();

    assert.equal(await row('address').locator('a').getAttribute('href'), URL_1);
    assert.equal(await page.locator('#health a').getAttribute('href'), 'http://localhost:3011/');
    assert.match(await row('address').textContent(), /opens on box only/);
    assert.match(await page.locator('#states .verb').textContent(), /cart.*one book in it/);
    assert.deepEqual(await lit(), [], 'nothing is lit before anything changed');
    assert.equal(await page.locator('#helm').isVisible(), false);

    await page.getByRole('button', { name: 'Start cart' }).click();
    await page.locator('.fact.moved').first().waitFor();
    assert.deepEqual(await lit(), ['address', 'files'], 'entering a state is compared with the run before it');
    assert.equal(await row('address').locator('mark a').getAttribute('href'), URL_2);
    assert.deepEqual(await row('files').locator('mark').allTextContents(), ['c.pdf']);
    assert.deepEqual(await row('files').locator('del').allTextContents(), ['b.pdf']);

    await page.getByRole('button', { name: 'Run pay' }).click();
    await page.waitForFunction(() => document.querySelector('.fact.moved strong')?.textContent === 'count');
    assert.deepEqual(await lit(), ['count'], 'only the last step\'s');
    await page.getByRole('button', { name: 'Previous step' }).click();
    assert.deepEqual(await lit(), ['address', 'files']);
    assert.match(await page.locator('#title').textContent(), /after step 1/);
    await page.getByRole('button', { name: 'Next step' }).click();

    facts = { ...facts, files: [] };
    await page.waitForFunction(() => document.querySelectorAll('.fact.moved').length === 2);
    assert.deepEqual(await row('files').locator('del').allTextContents(), ['a.pdf', 'c.pdf'], 'emptied, it stays in its place');

    // What changes how the outside answers is with the calls, and says what it is set to.
    await page.getByRole('button', { name: 'Actions' }).click();
    assert.deepEqual(await page.locator('#actions .verb').evaluateAll((v) => v.map((b) => b.dataset.name)), ['pay']);
    await page.getByRole('button', { name: 'Outside calls' }).click();
    assert.deepEqual(await page.locator('#doors .verb').evaluateAll((v) => v.map((b) => [b.dataset.name, b.checkVisibility()])), [['mood', true]]);
    await page.locator('#picks button', { hasText: 'Mail' }).click();
    assert.equal(await page.locator('#doors [data-name=mood]').isVisible(), false, 'the bank\'s, not the mail\'s');
    assert.match(await page.locator('#release [data-name=lag]').textContent(), /Now: 1$/);
    await page.locator('#picks button', { hasText: 'Bank' }).click();
    const pressed = () => page.locator('#doors [data-choice][aria-pressed=true]').allTextContents();
    assert.deepEqual(await pressed(), ['kind']);
    next.push({ ...facts, 'bank.mood': 'cross' });
    await page.locator('#doors [data-choice=cross]').click();
    await page.waitForFunction(() => document.querySelector('[data-choice=cross]').getAttribute('aria-pressed') === 'true');
    assert.deepEqual(await pressed(), ['cross']);
    assert.deepEqual(await lit(), ['bank.mood']);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.closeAllConnections(); server.close(); }
});
