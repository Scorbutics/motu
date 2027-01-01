// The app: the module (swift/linux-renderer/build-wasm.sh), alone on this thread. A request comes as text from
// the page; its answers go back, and the frame that follows one goes to the painter on `port`.
import { callsKotlin, loadKotlin } from './kotlin.js';
import { dated } from './dated.js';
import { Wasi, WasiExit } from './wasi.js';

let x = null;
let port = null;
// Of the apps in the module, the one launched first has its files as the bundle's: another gets an engine of its own.
let putBundle = () => {};
let bring = async () => {}; // the files of one app (stage.mjs --apart), or of all
let app = null; // its module's name
let launch = () => {}; // the process arguments one is given (stage.mjs --launch)
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A pack's files (stage.mjs): {path: [offset, length]} and their bytes. */
const unpacked = (index, bytes) => Object.entries(index).map(([path, [at, length]]) => [path, new Uint8Array(bytes, at, length)]);

async function start(base, compiled) {
  postMessage({ type: 'progress', step: 'download' });
  const get = (name) => fetch(new URL(`${name}.bin`, base)).then((r) => r.arrayBuffer());
  const [module, index, bytes] = await Promise.all([
    compiled ?? WebAssembly.compileStreaming(fetch(new URL('app.wasm', base))),
    fetch(new URL('files.json', base)).then((r) => r.json()),
    get('files'),
  ]);
  postMessage({ type: 'progress', step: 'start' });
  const log = (line) => postMessage({ type: 'log', line });
  // The apps' own fonts, which the engine knows by the names inside them (iOS: UIAppFonts).
  const fonts = [index.files, ...Object.values(index.apps)].flatMap(Object.keys).filter((path) => path.startsWith('/app-fonts/')).join(':');
  const wasi = new Wasi({
    // The app's bundle (stage.mjs --file): Foundation finds it by the process's path.
    args: ['/App.app/App'], stdout: log, stderr: log,
    env: { CFProcessPath: '/App.app/App', LANG: 'en_US.UTF-8', OPENSWIFTUI_FONT: '/fonts/Inter.ttf', OPENSWIFTUI_SYMBOLS: '/symbols.json', OPENSWIFTUI_ASSET_CATALOGS: '/catalogs:/App.app', OPENSWIFTUI_FONT_FALLBACK: '/fonts/Emoji.ttf', ...(fonts ? { OPENSWIFTUI_FONTS: fonts } : {}) },
  });
  // The bundle is there even for an app that brings no file for it: without its folder, Bundle.main stops the app.
  wasi.writeFile('/App.app/App', new Uint8Array());
  const all = [];
  const add = (files) => { for (const [path, bytes] of files) { all.push([path, bytes]); if (!path.startsWith('/bundles/')) wasi.writeFile(path, bytes); } };
  add(unpacked(index.files, bytes));
  for (const path of index.dated ?? []) { const [at, length] = index.files[path]; wasi.writeFile(path, encoder.encode(dated(decoder.decode(new Uint8Array(bytes, at, length))))); }
  launch = (name) => { wasi.args.push(...(index.launch?.[name] ?? [])); };
  bring = async (name) => {
    for (const each of name ? [name] : Object.keys(index.apps)) if (index.apps[each]) {
      const its = index.apps[each];
      delete index.apps[each];
      add(unpacked(its, await get(each)));
    }
  };
  putBundle = (name) => {
    putBundle = () => {};
    for (const [path, bytes] of all) if (path.startsWith(`/bundles/${name}/`)) wasi.writeFile(path.replace(`/bundles/${name}`, '/App.app'), bytes);
    return name;
  };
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

async function request(id, text) {
  if (!app) {
    const m = JSON.parse(text);
    if (m.type === 'app' && m.action === 'launch') { app = (m.activity ?? '').split('.')[0]; launch(app); await bring(app); putBundle(app); }
    else if (m.type === 'mount') await bring(); // An island does not say whose it is.
  }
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
    port.postMessage({ id, frame, app }, [frame.buffer]);
  }
  postMessage({ type: 'replies', id, replies, follows, ms: performance.now() - began });
}

// In the order asked, though a launch waits for its app's files.
let turn = Promise.resolve();
onmessage = ({ data: m }) => { turn = turn.then(() => take(m)); };
async function take(m) {
  try {
    if (m.type === 'start') { port = m.port; await start(m.base, m.module); }
    else await request(m.id, m.text);
  } catch (e) {
    postMessage({ type: 'failed', message: e instanceof WasiExit ? `the app exited with ${e.code}` : `the app stopped: ${e?.stack ?? e}` });
  }
}
