// The page: the iOS engine (OpenSwiftUI compiled to wasm32-wasi) in two workers. The app worker runs
// the module, the render worker draws its frames on this page's canvas, and between them a
// SharedArrayBuffer carries each frame's binary display list (so the page must be cross-origin
// isolated: COOP/COEP, see serve.mjs). This thread drives the run loop on requestAnimationFrame and
// turns the pointer and the keyboard into the engine's input.
//
//   ?target=<island>&seed.<key>=<json or text>   one island on its own (the default: the counter card)
//   ?bridge[&lagoon=<origin>]                    answers NRP for the page that frames this one, with
//                                                the Android web lagoon's postMessage set (motuNrp…)
import { FrameBuffer } from './frame-buffer.js';

const params = new URLSearchParams(location.search);
const BRIDGE = params.has('bridge');
const LAGOON = params.get('lagoon'); // the framing page's origin, when it is known: others are not answered
const MODULE_URL = params.get('module') ?? '/module/HeadlessWasmBrowser.wasm';
const FONT_URL = params.get('font') ?? '/font/DejaVuSans.ttf';
const SLOT = 'screen';
const t0 = performance.now();
const since = () => Math.round(performance.now() - t0);

const canvas = document.getElementById('screen');
const status = document.getElementById('status');
const log = (line) => { console.log(`[ios-wasm] ${line}`); if (status) status.textContent = line; };

// What the page shows, for a test or a person: the last frame drawn and the semantics answered.
const state = window.motuIos = { ready: false, drawn: null, settled: null, events: [], failed: null, frames: 0 };

function toParent(message) {
  if (BRIDGE && window.parent !== window) window.parent.postMessage(message, LAGOON ?? '*');
}

function fail(message) {
  state.failed = message;
  log(`failed: ${message}`);
  toParent({ motuNrpFailed: message });
}

if (!crossOriginIsolated) {
  fail('the page is not cross-origin isolated (COOP/COEP): no SharedArrayBuffer');
  throw new Error(state.failed);
}

// ---- The engine's files: the example's asset catalog, one image set whose PNG is only a header (the
// engine reads a PNG's signature and size).
function catalogFiles() {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 64, 0, 0, 0, 48, 8, 6, 0, 0, 0, 0, 0, 0, 0]);
  const contents = '{"images":[{"filename":"wave@2x.png","idiom":"universal","scale":"2x"}],"info":{"version":1,"author":"xcode"}}';
  const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
  return {
    '/catalog/Assets.xcassets/wave.imageset/Contents.json': b64(new TextEncoder().encode(contents)),
    '/catalog/Assets.xcassets/wave.imageset/wave@2x.png': b64(png),
  };
}

// ---- The workers.
const sab = FrameBuffer.create();
const app = new Worker(new URL('./app-worker.js', import.meta.url), { type: 'module' });
const render = new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' });
const offscreen = canvas.transferControlToOffscreen();
render.postMessage({ type: 'start', canvas: offscreen, sab, fontUrl: FONT_URL }, [offscreen]);

const pending = new Map(); // NRP id -> resolve
const bitmaps = new Map(); // bitmap id -> resolve
let nextId = 1;
let scale = 3; // device pixels per point, from the frames drawn
let liveListeners = []; // (events) => void: the bridge, forwarding events that come between requests

app.onmessage = (e) => {
  const m = e.data;
  switch (m.type) {
    case 'progress': log(`progress: ${m.step}`); toParent({ motuNrpProgress: { step: m.step, at: since() } }); break;
    case 'log': console.log(`[module ${m.stream}] ${m.line}`); break;
    case 'ready': onReady(); break;
    case 'failed':
      if (m.id && pending.has(m.id)) { pending.get(m.id)({ failed: m.message }); pending.delete(m.id); } else fail(m.message);
      break;
    case 'nrp': pending.get(m.id)?.(m); pending.delete(m.id); break;
    case 'events':
      state.events.push(...m.events);
      for (const listener of liveListeners) listener(m.events);
      break;
    case 'focus': render.postMessage({ type: 'focus', frame: m.frame }); break;
  }
};
render.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'drawn') {
    state.drawn = m;
    state.frames++;
    scale = m.scale;
    canvas.style.width = `${m.width}px`;
    canvas.style.height = `${m.height}px`;
  } else if (m.type === 'bitmap') {
    bitmaps.get(m.id)?.(m);
    bitmaps.delete(m.id);
  } else if (m.type === 'failed') fail(m.message);
};

/** One NRP request (an object with its seq); the module's replies and the frame they drew, if any. */
function nrp(message) {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    app.postMessage({ type: 'nrp', id, text: JSON.stringify(message), time: (performance.now() - t0) / 1000 });
  });
}

/** The picture of frame `seq` once the render worker has drawn it. */
function bitmap(seq) {
  const id = nextId++;
  return new Promise((resolve) => { bitmaps.set(id, resolve); render.postMessage({ type: 'bitmap', id, seq }); });
}

/** The colour drawn at a point (in points) of the last frame: [r, g, b, a], for tests. */
state.pixel = async (x, y) => {
  const picture = await bitmap(state.drawn?.seq ?? 0);
  const c = new OffscreenCanvas(picture.width, picture.height);
  const g = c.getContext('2d');
  g.drawImage(picture.bitmap, 0, 0);
  return [...g.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data];
};

// ---- The run loop: every animation frame, a tick; the module draws only when it wants a frame.
function loop(now) {
  app.postMessage({ type: 'tick', time: (now - t0) / 1000 });
  requestAnimationFrame(loop);
}

// ---- Input: the pointer in points, the keyboard as key codes (Tab, Space, Enter, …).
function point(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
const PHASES = { pointerdown: 0, pointermove: 1, pointerup: 2, pointercancel: 3 };
for (const type of Object.keys(PHASES)) {
  canvas.addEventListener(type, (e) => {
    if (type === 'pointermove' && e.buttons === 0 && e.pointerType === 'mouse') return; // hover: no touch
    if (type === 'pointerdown') canvas.setPointerCapture(e.pointerId);
    const { x, y } = point(e);
    app.postMessage({ type: 'pointer', phase: PHASES[type], id: e.pointerId, x, y });
    e.preventDefault();
  });
}
canvas.tabIndex = 0;
for (const type of ['keydown', 'keyup']) {
  canvas.addEventListener(type, (e) => {
    if (['Tab', 'Space', 'Enter'].includes(e.code)) e.preventDefault(); // the engine's, not the page's
    app.postMessage({ type: 'key', code: e.code, down: type === 'keydown', shift: e.shiftKey });
  });
}

// ---- Boot.
app.postMessage({
  type: 'boot', moduleUrl: MODULE_URL, fontUrl: FONT_URL, fontPath: '/fonts/DejaVuSans.ttf', sab,
  files: catalogFiles(), env: { OPENSWIFTUI_ASSET_CATALOGS: '/catalog/Assets.xcassets' },
});

async function onReady() {
  const hello = await nrp({ type: 'hello', seq: 0, v: 0 });
  state.hello = hello.replies?.[0];
  requestAnimationFrame(loop);
  if (BRIDGE) return startBridge();
  const target = params.get('target') ?? 'HeadlessWasmBrowser.CounterCard';
  const seed = {};
  for (const [key, value] of params) {
    if (!key.startsWith('seed.')) continue;
    try { seed[key.slice(5)] = JSON.parse(value); } catch { seed[key.slice(5)] = value; }
  }
  const mounted = await nrp({ type: 'mount', seq: 1, slot: SLOT, target, seed });
  const settled = mounted.replies?.find((r) => r.type === 'settled');
  state.settled = settled ?? null;
  state.ready = true;
  log(settled ? `mounted ${target} at ${since()} ms` : `mount: ${JSON.stringify(mounted.replies ?? mounted.failed)}`);
  canvas.focus();
}

// ---- The bridge: NRP for the page that frames this one, as the Android web lagoon answers it.
// Requests come as {motuNrp: text}; each reply goes back the same way, a settled frame with its
// picture as a PNG (frame: 'png'). Events that come between requests (a tap on the canvas) go too.
function startBridge() {
  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const toPng = async (image) => {
    const c = new OffscreenCanvas(image.width, image.height);
    c.getContext('2d').drawImage(image, 0, 0);
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    return { png: b64(bytes), pngSha256: await sha256(bytes) };
  };
  let origin = LAGOON;
  const post = (m) => { if (origin) window.parent.postMessage({ motuNrp: JSON.stringify(m) }, origin); };
  liveListeners.push((events) => { for (const ev of events) post(ev); });
  let inOrder = Promise.resolve();
  addEventListener('message', (e) => {
    if (e.source !== window.parent || typeof e.data?.motuNrp !== 'string') return;
    if (LAGOON && e.origin !== LAGOON) return; // not the lagoon this page was opened for
    origin = e.origin;
    let message;
    try { message = JSON.parse(e.data.motuNrp); } catch { post({ type: 'error', seq: 0, code: 1, message: 'not JSON' }); return; }
    inOrder = inOrder.then(async () => {
      const answer = await nrp(message);
      if (answer.failed) { post({ type: 'error', seq: message.seq ?? 0, code: 2, message: `the in-browser renderer: ${answer.failed}` }); return; }
      for (const reply of answer.replies) {
        if (reply.type === 'settled' && reply.frame === 'follows' && answer.frameSeq != null) {
          const picture = await bitmap(answer.frameSeq);
          const frame = picture.bitmap ? await toPng(picture.bitmap) : {};
          state.settled = reply;
          post({ ...reply, ...frame, ...(frame.png ? { frame: 'png', width: picture.width, height: picture.height } : { frame: undefined }) });
        } else post(reply);
      }
    }).catch((err) => post({ type: 'error', seq: message.seq ?? 0, code: 2, message: `the in-browser renderer: ${err?.message ?? err}` }));
  });
  toParent({ motuNrpCredit: 'OpenSwiftUI (MIT) compiled to WebAssembly; fonts: DejaVu Sans' });
  state.ready = true;
  toParent({ motuNrpReady: true });
  log('bridge: answering the page that framed this one');
}
