// The renderer a published lagoon frames (`?bridge`): the iOS apps' WebAssembly module in one worker, Skia
// (CanvasKit) in another, and this page between them and the lagoon, whose postMessage protocol is the
// Android renderer's (native-islands' FrameSocket). An app's frame goes from worker to worker as a
// transferred buffer, its picture to the lagoon as an ImageBitmap: no SharedArrayBuffer, so the page needs
// no cross-origin isolation.
//
//   ?app=<Module.App>   without a lagoon: that app on this page, live (default Wiggles), for trying a build
const params = new URLSearchParams(location.search);
const BRIDGE = params.has('bridge') && window.parent !== window;
const status = document.getElementById('status');
const toParent = (m, transfer = []) => { if (BRIDGE) window.parent.postMessage(m, '*', transfer); };

const engine = new Worker(new URL('engine-worker.js', import.meta.url), { type: 'module' });
const painter = new Worker(new URL('paint-worker.js', import.meta.url), { type: 'module' });
const channel = new MessageChannel();

let nextId = 0;
const asked = new Map(); // id → resolve(replies)
const pictures = new Map(); // id → resolve(picture or null)
let started = 0;
let failed = null;

function fail(message) {
  if (failed) return;
  failed = message;
  console.error(`motu ios-wasm: ${message}`);
  status.textContent = message;
  for (const resolve of asked.values()) resolve({ failed: message });
  for (const resolve of pictures.values()) resolve(null);
  asked.clear();
  pictures.clear();
  toParent({ motuNrpFailed: message });
}

const progress = (step) => { status.textContent = step; toParent({ motuNrpProgress: { step, at: Math.round(performance.now()) } }); };
function onMessage({ data: m }) {
  if (m.type === 'progress') progress(m.step);
  else if (m.type === 'log') console.log(`[ios] ${m.line}`);
  else if (m.type === 'failed') fail(m.message);
  else if (m.type === 'ready') { if (++started === 2) ready(); }
  else if (m.type === 'replies') { asked.get(m.id)?.(m); asked.delete(m.id); }
  else if (m.type === 'picture') { pictures.get(m.id)?.(m.bitmap ? m : null); pictures.delete(m.id); }
}
for (const [worker, name] of [[engine, 'the app'], [painter, 'the painter']]) {
  worker.onmessage = onMessage;
  worker.onerror = (e) => fail(`${name} stopped: ${e.message ?? 'its script did not load'}`);
}
const base = new URL('.', import.meta.url).href;
engine.postMessage({ type: 'start', base, port: channel.port1 }, [channel.port1]);
painter.postMessage({ type: 'start', base, port: channel.port2 }, [channel.port2]);

/** One request: `answered` when the app answered, `picture` when its frame, if it has one, is drawn. */
function ask(message) {
  const id = ++nextId;
  const answered = failed ? Promise.resolve({ failed }) : new Promise((r) => asked.set(id, r));
  const drawn = failed ? Promise.resolve(null) : new Promise((r) => pictures.set(id, r));
  if (!failed) engine.postMessage({ type: 'request', id, text: JSON.stringify(message) });
  return {
    answered: answered.then((a) => { if (!a.follows) { pictures.get(id)?.(null); pictures.delete(id); } return a; }),
    picture: drawn,
  };
}

function ready() {
  if (!BRIDGE) return alone();
  toParent({ motuNrpCredit: { text: 'OpenSwiftUI (MIT), Skia, Inter' , href: 'https://github.com/OpenSwiftUIProject/OpenSwiftUI' } });
  progress('screen');
  toParent({ motuNrpReady: true });
}

// ---- The lagoon's requests, answered in order. A tick's picture may follow its answer (`motuNrpPictures`),
// one at most still being drawn: the next tick's answer waits for it, so frames never pile up.
let bitmaps = false, apart = false;
let inOrder = Promise.resolve();
let drawing = Promise.resolve();
const png = async ({ bitmap, width, height }) => {
  const c = new OffscreenCanvas(width, height);
  c.getContext('2d').drawImage(bitmap, 0, 0);
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
if (BRIDGE) addEventListener('message', (e) => {
  if (e.source !== window.parent) return;
  if (e.data?.motuNrpBitmaps === true) { bitmaps = true; apart = e.data.motuNrpPictures === true; return; }
  if (typeof e.data?.motuNrp !== 'string') return;
  const msg = JSON.parse(e.data.motuNrp);
  const { answered, picture } = ask(msg);
  inOrder = inOrder.then(async () => {
    const a = await answered;
    if (a.failed) return toParent({ motuNrp: JSON.stringify({ type: 'error', seq: msg.seq, code: 2, message: a.failed }) });
    for (const r of a.replies) {
      if (r.frame !== 'follows') { toParent({ motuNrp: JSON.stringify(r) }); continue; }
      if (apart && msg.type === 'tick') {
        await drawing;
        drawing = picture.then((p) => { if (p) toParent({ motuNrpPicture: { seq: msg.seq, width: p.width, height: p.height }, motuNrpBitmap: p.bitmap }, [p.bitmap]); });
        toParent({ motuNrp: JSON.stringify(r) });
        continue;
      }
      await drawing;
      const p = await picture;
      if (!p) toParent({ motuNrp: JSON.stringify({ ...r, frame: 'none' }) });
      else if (bitmaps) toParent({ motuNrp: JSON.stringify({ ...r, frame: 'bitmap', width: p.width, height: p.height }), motuNrpBitmap: p.bitmap }, [p.bitmap]);
      else toParent({ motuNrp: JSON.stringify({ ...r, frame: 'png', png: await png(p) }) });
    }
  }).catch((err) => toParent({ motuNrp: JSON.stringify({ type: 'error', seq: msg.seq, code: 2, message: String(err?.message ?? err) }) }));
});

// ---- On its own page: one app, live, with what its frames cost on `window.motuIos`.
async function alone() {
  const state = (window.motuIos = { launched: null, frames: [], error: null, animating: false });
  const canvas = document.createElement('canvas');
  document.body.prepend(canvas);
  const g = canvas.getContext('bitmaprenderer');
  let seq = 0;
  const show = (p) => {
    if (!p) return;
    if (canvas.width !== p.width || canvas.height !== p.height) {
      canvas.width = p.width; canvas.height = p.height;
      canvas.style.width = `${p.width / 3}px`; canvas.style.height = `${p.height / 3}px`;
    }
    g.transferFromImageBitmap(p.bitmap);
  };
  const send = async (m, cost = {}) => {
    const { answered, picture } = ask({ slot: 'app', seq: ++seq, ...m });
    const a = await answered;
    cost.engine = a.ms;
    const r = a.replies?.at(-1) ?? { type: 'error', message: a.failed };
    if (r.type === 'error') { state.error = r.message; status.textContent = r.message; }
    const p = await picture;
    cost.paint = p?.ms;
    cost.bytes = p?.bytes;
    show(p);
    return r;
  };
  window.motuIos.send = send;
  const t0 = performance.now();
  state.launched = await send({ type: 'app', action: 'launch', activity: params.get('app') ?? 'Wiggles.Wiggles_iOSApp', picture: true });
  status.textContent = `launched in ${Math.round(performance.now() - t0)} ms`;
  const PHASE = { pointerdown: 'down', pointermove: 'move', pointerup: 'up', pointercancel: 'cancel' };
  for (const [type, phase] of Object.entries(PHASE)) canvas.addEventListener(type, (e) => {
    if (type === 'pointermove' && !e.buttons) return;
    if (type === 'pointerdown') canvas.setPointerCapture(e.pointerId);
    const b = canvas.getBoundingClientRect();
    void send({ type: 'app', action: 'pointer', phase, id: 0, x: Math.round((e.clientX - b.left) * 3), y: Math.round((e.clientY - b.top) * 3) });
  });
  let last = performance.now();
  for (;;) {
    await new Promise(requestAnimationFrame);
    const now = performance.now();
    const cost = {};
    const r = await send({ type: 'tick', dtMs: Math.min(100, Math.round(now - last)) }, cost);
    state.animating = r.animating === true;
    if (r.frame) state.frames.push({ ...cost, at: now, ms: performance.now() - now, interval: now - last });
    last = now;
  }
}
