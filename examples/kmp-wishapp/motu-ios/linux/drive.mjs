// Drive the app the way a person does, through the renderer's own protocol, and hold what it shows to what its
// Kotlin stores: node drive.mjs [ws://127.0.0.1:8787], against a renderer run-renderer.sh started on an empty
// MOTU_APP_HOME (its default). Exit 1: something it shows is wrong; 2: no renderer to ask.
const url = process.argv[2] ?? 'ws://127.0.0.1:8787';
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
const send = (body) => new Promise((ok) => {
  waiting.set(++seq, ok);
  setTimeout(() => { console.error(`drive: no answer to ${JSON.stringify(body)}`); process.exit(2); }, 30_000).unref();
  ws.send(JSON.stringify({ slot: '', ...body, seq }));
});

let screen = [];
let nodes = [];
const act = async (action, more = {}) => {
  const answer = await send({ type: 'app', action, picture: true, ...more });
  if (answer.type === 'error') throw new Error(`${action} ${JSON.stringify(more)}: ${answer.message}`);
  const texts = (view) => [...(view.text ? [view] : []), ...(view.children ?? []).flatMap(texts)];
  // Only what is on the phone: a screen under another in the stack is drawn beside it.
  screen = texts(answer.inspect.views).filter((t) => t.frame[0] >= 0 && t.frame[0] < 402).map((t) => t.text);
  nodes = answer.semantics?.nodes ?? [];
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
ws.close();
process.exit(failed ? 1 : 0);
