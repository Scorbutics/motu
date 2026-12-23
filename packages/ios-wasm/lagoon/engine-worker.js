// The app: the module (swift/linux-renderer/build-wasm.sh), alone on this thread. A request comes as text from
// the page; its answers go back, and the frame that follows one goes to the painter on `port`.
import { callsKotlin, loadKotlin } from './kotlin.js';
import { Wasi, WasiExit } from './wasi.js';

let x = null;
let port = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The app's files, packed by stage.mjs: {path: [offset, length]} and their bytes. */
export async function files(base) {
  const [index, bytes] = await Promise.all([
    fetch(new URL('files.json', base)).then((r) => r.json()),
    fetch(new URL('files.bin', base)).then((r) => r.arrayBuffer()),
  ]);
  return Object.entries(index).map(([path, [at, length]]) => [path, new Uint8Array(bytes, at, length)]);
}

async function start(base, compiled) {
  postMessage({ type: 'progress', step: 'download' });
  const [module, all] = await Promise.all([compiled ?? WebAssembly.compileStreaming(fetch(new URL('app.wasm', base))), files(base)]);
  postMessage({ type: 'progress', step: 'start' });
  const log = (line) => postMessage({ type: 'log', line });
  const wasi = new Wasi({
    // The app's bundle (stage.mjs --file): Foundation finds it by the process's path.
    args: ['/App.app/App'], stdout: log, stderr: log,
    env: { CFProcessPath: '/App.app/App', OPENSWIFTUI_FONT: '/fonts/Inter.ttf', OPENSWIFTUI_SYMBOLS: '/symbols.json', OPENSWIFTUI_ASSET_CATALOGS: '/catalogs' },
  });
  // The bundle is there even for an app that brings no file for it: without its folder, Bundle.main stops the app.
  wasi.writeFile('/App.app/App', new Uint8Array());
  for (const [path, bytes] of all) wasi.writeFile(path, bytes);
  const kotlin = callsKotlin(module) ? await loadKotlin(base) : null;
  const instance = await WebAssembly.instantiate(module, kotlin ? { ...wasi.imports, motu_kmp: kotlin.exports } : wasi.imports);
  kotlin?.connect(instance);
  wasi.start(instance);
  x = instance.exports;
  x._initialize();
  x.motu_start();
  // Compiled once: the page gives it to the next engine.
  postMessage({ type: 'ready', module });
}

function request(id, text) {
  const began = performance.now();
  const bytes = encoder.encode(text);
  const p = x.motu_alloc(bytes.length);
  new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes);
  const n = x.motu_request(p, bytes.length);
  x.motu_free(p);
  const replies = JSON.parse(decoder.decode(new Uint8Array(x.memory.buffer, x.motu_out_ptr(), n)));
  const follows = replies.some((r) => r.frame === 'follows');
  if (follows) {
    const frame = new Uint8Array(x.memory.buffer, x.motu_frame_ptr(), x.motu_frame_len()).slice();
    port.postMessage({ id, frame }, [frame.buffer]);
  }
  postMessage({ type: 'replies', id, replies, follows, ms: performance.now() - began });
}

onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'start') { port = m.port; await start(m.base, m.module); }
    else request(m.id, m.text);
  } catch (e) {
    postMessage({ type: 'failed', message: e instanceof WasiExit ? `the app exited with ${e.code}` : `the app stopped: ${e?.stack ?? e}` });
  }
};
