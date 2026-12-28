// The app worker: the iOS engine's WebAssembly module (OpenSwiftUI's HeadlessWasmBrowser, a WASI
// reactor), alone on this thread. The page's requestAnimationFrame posts `tick`s; on each, the module
// renders a frame when it wants one (an animation running, a change not drawn yet) and the frame's
// binary display list goes into the shared buffer for the render worker. NRP requests, the pointer and
// the keyboard come as messages and are answered as messages.
import { Wasi, WasiExit } from './wasi.js';
import { FrameBuffer } from './frame-buffer.js';

let x = null; // the module's exports
let wasi = null;
let frames = null; // FrameBuffer
let frameSeq = 0;
let dirty = false; // a change (input, a request) the next tick must draw
let dueAt = null; // the page time (s) the module wants its next frame at
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function out(length) {
  return decoder.decode(new Uint8Array(x.memory.buffer, x.motu_out_ptr(), length));
}

function withString(text, call) {
  const bytes = encoder.encode(text);
  const ptr = x.motu_alloc(bytes.length);
  new Uint8Array(x.memory.buffer, ptr, bytes.length).set(bytes);
  try { return call(ptr, bytes.length); } finally { x.motu_free(ptr); }
}

/** The frame the module holds, into the shared buffer; its sequence number. */
function publishFrame(pageTime) {
  const bytes = new Uint8Array(x.memory.buffer, x.motu_frame_ptr(), x.motu_frame_len());
  frameSeq = frames.write(bytes);
  return frameSeq;
}

/** When the module wants its next frame, as a page time; null: none. */
function schedule(pageTime) {
  const next = x.motu_next_frame_in();
  dueAt = next >= 0 ? pageTime + next : null;
}

function events() {
  const list = JSON.parse(out(x.motu_events()));
  if (list.length) postMessage({ type: 'events', events: list });
}

async function boot({ moduleUrl, fontUrl, fontPath, files = {}, env = {}, sab }) {
  frames = new FrameBuffer(sab);
  postMessage({ type: 'progress', step: 'download' });
  const [module, font] = await Promise.all([
    WebAssembly.compileStreaming(fetch(moduleUrl)),
    fontUrl ? fetch(fontUrl).then((r) => r.arrayBuffer()) : null,
  ]);
  postMessage({ type: 'progress', step: 'instantiate' });
  wasi = new Wasi({
    args: ['/HeadlessWasmBrowser.wasm'],
    env: { ...(font ? { OPENSWIFTUI_FONT: fontPath } : {}), ...env },
    stdout: (line) => postMessage({ type: 'log', stream: 'stdout', line }),
    stderr: (line) => postMessage({ type: 'log', stream: 'stderr', line }),
  });
  if (font) wasi.writeFile(fontPath, new Uint8Array(font));
  for (const [path, base64] of Object.entries(files)) wasi.writeFile(path, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
  const instance = await WebAssembly.instantiate(module, wasi.imports);
  wasi.start(instance);
  x = instance.exports;
  x._initialize();
  postMessage({ type: 'ready' });
}

function request(text, pageTime) {
  const replies = JSON.parse(withString(text, (p, n) => out(x.motu_request(p, n))));
  let seq = null;
  if (replies.some((r) => r.frame === 'follows')) seq = publishFrame(pageTime);
  schedule(pageTime);
  events();
  return { replies, frameSeq: seq };
}

/** One step of the run loop, at the page's requestAnimationFrame time (seconds). */
function tick(pageTime) {
  if (!dirty && (dueAt === null || pageTime < dueAt)) return;
  dirty = false;
  if (!x.motu_live_frame(pageTime)) return;
  publishFrame(pageTime);
  schedule(pageTime);
  events();
  postMessage({ type: 'frame', seq: frameSeq, next: dueAt === null ? null : dueAt - pageTime });
}

onmessage = async (e) => {
  const m = e.data;
  try {
    switch (m.type) {
      case 'boot': await boot(m); break;
      case 'nrp': postMessage({ type: 'nrp', id: m.id, ...request(m.text, m.time) }); break;
      case 'tick': tick(m.time); break;
      case 'pointer':
        if (x.motu_pointer(m.phase, m.id, m.x, m.y)) postMessage({ type: 'taken', phase: m.phase });
        dirty = true;
        events();
        break;
      case 'key': {
        const did = withString(m.code, (p, n) => x.motu_key(p, n, m.down ? 1 : 0, m.shift ? 1 : 0));
        if (did) {
          dirty = true;
          postMessage({ type: 'focus', frame: JSON.parse(out(x.motu_keyboard_focus())) });
        }
        events();
        break;
      }
    }
  } catch (error) {
    const message = error instanceof WasiExit ? `the module exited with ${error.code}` : String(error && error.stack || error);
    postMessage({ type: 'failed', message, id: m.id });
  }
};
