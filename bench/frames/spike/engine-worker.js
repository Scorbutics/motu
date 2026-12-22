// Runs OpenSwiftUI's HeadlessWasmBench (a wasm32-wasi command module) in a browser worker, through an
// in-memory WASI (browser_wasi_shim): the font the engine measures with at /font/Inter.ttf, every line
// it prints sent to the page. What it prints is the same as under Node or wasmtime.
import { WASI, File, Directory, OpenFile, PreopenDirectory, ConsoleStdout } from './node_modules/@bjorn3/browser_wasi_shim/dist/index.js';

self.onmessage = async ({ data: { passes, cull } }) => {
  try {
    const t0 = performance.now();
    const [module, font] = await Promise.all([
      WebAssembly.compileStreaming(fetch('engine/HeadlessWasmBench.wasm')),
      fetch('font/Inter.ttf').then((r) => r.arrayBuffer()),
    ]);
    const compiled = performance.now() - t0;
    const out = [], err = [];
    const root = new PreopenDirectory('/', new Map([
      ['HeadlessWasmBench.wasm', new File(new Uint8Array(0))],
      ['font', new Directory(new Map([['Inter.ttf', new File(new Uint8Array(font))]]))],
      ['tmp', new Directory(new Map())],
    ]));
    const wasi = new WASI(
      ['/HeadlessWasmBench.wasm', String(passes), cull ? '1' : '0'],
      ['OPENSWIFTUI_FONT=/font/Inter.ttf', 'OPENSWIFTUI_TEXT_HARFBUZZ=1'],
      [new OpenFile(new File(new Uint8Array(0))),
       ConsoleStdout.lineBuffered((l) => out.push(l)),
       ConsoleStdout.lineBuffered((l) => { err.push(l); self.postMessage({ log: l }); }),
       root],
    );
    const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi.wasiImport });
    const t1 = performance.now();
    let code = 0;
    try { code = wasi.start(instance); } catch (e) { code = String(e); }
    self.postMessage({ done: true, code, compiled, ran: performance.now() - t1, lines: out, log: err.join('\n') });
  } catch (e) {
    self.postMessage({ done: true, code: String(e && e.stack || e), lines: [], log: '' });
  }
};
