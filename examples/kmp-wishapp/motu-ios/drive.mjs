// Drive the app the way a person does, through the renderer's own protocol, and hold what it shows to what its
// Kotlin stores.
//
//   node drive.mjs [ws://127.0.0.1:8787]       a renderer linux/run-renderer.sh started on an empty MOTU_APP_HOME
//                                              (its default)
//   node drive.mjs http://127.0.0.1:8921/      the browser's build, in Chrome: `STAGE_ONLY=1 ./publish.sh`, then
//        [--shots <dir>]                       `node packages/ios-wasm/stage.mjs --serve <this>/.web`. PLAYWRIGHT names
//                                              playwright's index.js when node does not find it from here.
//
// Exit 1: something it shows is wrong; 2: no renderer to ask.
import { createRequire } from 'node:module';
import { join } from 'node:path';

const url = process.argv[2] ?? 'ws://127.0.0.1:8787';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const target = await (url.startsWith('http') ? inChrome() : overSocket());

async function overSocket() {
  const ws = new WebSocket(url);
  await new Promise((ok) => {
    ws.onopen = ok;
    ws.onerror = () => { console.error(`drive: no renderer at ${url}`); process.exit(2); };
  });
  let seq = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    const message = JSON.parse(data);
    waiting.get(message.seq)?.(message);
    waiting.delete(message.seq);
  };
  return {
    send: (body) => new Promise((ok) => {
      waiting.set(++seq, ok);
      setTimeout(() => { console.error(`drive: no answer to ${JSON.stringify(body)}`); process.exit(2); }, 30_000).unref();
      ws.send(JSON.stringify({ slot: '', ...body, seq }));
    }),
    close: () => ws.close(),
  };
}

/** The staged page, live as in a lagoon: what an action sets in motion comes to rest before the next. */
async function inChrome() {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=gl', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 460, height: 960 } });
  const said = [];
  page.on('console', (m) => said.push(m.text()));
  page.on('pageerror', (e) => said.push(`error: ${e.message}`));
  await page.goto(`${url}?app=WishApp.WishApp`);
  const quit = async (why) => { console.error(`drive: ${why}\n${said.slice(-30).join('\n')}`); await browser.close(); process.exit(2); };
  await page.waitForFunction(() => window.motuIos?.launched || window.motuIos?.error, null, { timeout: 45_000 }).catch(() => quit('the app did not open'));
  const failed = await page.evaluate(() => window.motuIos.error);
  if (failed) await quit(failed);
  let shot = 0;
  const ask = (body) => page.evaluate((m) => window.motuIos.send(m), body);
  return {
    async send(body) {
      const answer = await ask(body);
      if (answer.type === 'error' || body.type !== 'app') return answer;
      // At rest: what the app does a little later (its own delays) has begun, and nothing has moved for a while.
      await page.waitForTimeout(400);
      await page.evaluate(async () => {
        for (let still = 0, left = 200; still < 6 && left > 0; left--) {
          await new Promise((next) => setTimeout(next, 50));
          still = window.motuIos.animating ? 0 : still + 1;
        }
      });
      if (shots) await page.screenshot({ path: join(shots, `${String(++shot).padStart(2, '0')}-${body.action}.png`) });
      return ask({ type: 'app', action: 'state', picture: false });
    },
    close: () => browser.close(),
  };
}

const { send } = target;
let screen = [];
let nodes = [];
const act = async (action, more = {}) => {
  const answer = await send({ type: 'app', action, picture: true, ...more });
  if (answer.type === 'error') throw new Error(`${action} ${JSON.stringify(more)}: ${answer.message}`);
  const texts = (view) => [...(view.text ? [view] : []), ...(view.children ?? []).flatMap(texts)];
  nodes = answer.semantics?.nodes ?? [];
  screen = answer.inspect
    // Only what is on the phone: a screen under another in the stack is drawn beside it.
    ? texts(answer.inspect.views).filter((t) => t.frame[0] >= 0 && t.frame[0] < 402).map((t) => t.text)
    // A browser's answer has no drawing in it, but what is read aloud: an element's texts, one after another.
    : nodes.flatMap((n) => (n.text.includes(', ') ? [n.text, ...n.text.split(', ')] : [n.text]));
};
const tap = (text) => act('tap', { text });
/** The nth text field: the app gives them no label, and they are the screen's first elements. */
const field = (n) => act('tap', { node: nodes[n].id });
let failed = 0;
const shows = (what, ...texts) => {
  const rest = [...screen];
  const missing = texts.filter((t) => !rest.includes(t) || !rest.splice(rest.indexOf(t), 1));
  if (missing.length) failed++;
  console.log(`${missing.length ? '✗' : '✓'} ${what}${missing.length ? `: no ${missing.join(', ')} in ${screen.join(' | ')}` : ''}`);
};

await send({ type: 'display', reset: true });
await act('launch', { fresh: true, activity: 'WishApp.WishApp' });
await act('state');
shows('starts on its main screen, with an empty database', 'Wishapp', 'Completed', '0', '0');
await tap('Compose');
await field(0);
await act('text', { text: 'Bikee' });
await act('key', { key: 'Backspace' });
await field(1);
await act('text', { text: 'Red one' });
shows('a new wish takes what is typed', 'Bike', 'Red one');
await act('back');
await act('state');
shows('its Kotlin counts it', '1');
await tap('All');
shows('and lists it, read back from SQLDelight', 'Bike', 'Red one');
await tap('Bike');
shows('and opens it', 'TITLE', 'Bike', 'COMMENT', 'Red one');
await tap('Tag');
await act('tap', { node: nodes.find((n) => n.text.includes('Enter tag name')).id });
await act('text', { text: 'Tools' });
await tap('Create "Tools"');
await act('state');
await tap('Done');
await act('back');
await act('back');
await act('state');
shows('a tag made for it has a row of its own', 'Tools');
await tap('Settings');
shows('the settings open over it', 'Settings', 'Privacy Policy', 'Backup and restore');

// The states it starts in, one after the other: what the journey above stored is in neither.
await act('launch', { fresh: true, activity: 'WishApp.WishApp', state: 'sample-wishes' });
await act('state');
shows('opens with the sample wishes, counted by label', '5', 'Birthday', '3', 'Technics', '2');
if (screen.includes('Tools')) { failed++; console.log('✗ but the journey\'s tag is still there'); }
await tap('All');
shows('and lists them', 'Macbook Pro 14″', 'Garmin Forerunner 955', 'Robotic Vacuum', 'LEATHERMAN Multitool', 'Scarf');
// A renderer process keeps its data: there, a fresh install is a new process (MOTU_APP_HOME).
if (url.startsWith('http')) {
  await act('launch', { fresh: true, activity: 'WishApp.WishApp' });
  await act('state');
  shows('and a fresh install after them has none', 'Wishapp', '0', '0');
  if (screen.includes('Birthday')) { failed++; console.log('✗ but a sample tag is still there'); }
}
const unknown = await send({ type: 'app', action: 'launch', fresh: true, activity: 'WishApp.WishApp', state: 'nope' });
const refused = unknown.type === 'error' && unknown.message.includes('sample-wishes');
if (!refused) failed++;
console.log(`${refused ? '✓' : '✗'} a state it does not have is refused, naming those it has`);
await target.close();
process.exit(failed ? 1 : 0);
