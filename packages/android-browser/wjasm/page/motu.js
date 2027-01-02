// motu's renderer protocol on WjASM's page (snap/web/snap-web.js), as its plugin: &plugin=<this file>.
// stage-web.js stages it beside the page.
//
// &bridge (with mode=restore): the renderer of the page that frames this one, as motu's lagoon speaks to its
// in-browser renderer (@motujs/native-islands FrameSocket): NRP messages posted in as { motuNrp: text },
// every answer posted back the same way, and motuNrpReady / motuNrpCredit / motuNrpProgress / motuNrpFailed
// around them. Pictures come from /dev/motu-frames (raw, made a PNG or a bitmap here) or, on the GPU, from
// hwui's render thread (aosp-wasm/gl/SkiaWebGLOffscreen.cpp).
// &script=<url> (with mode=restore): NRP messages fed to standard input after the restore, one per answer
// (as robo/nrp-node.js does in Node); the answers in window.__spike.answers, each PNG drawn on #frame.
import "./frames-device.js"; // self.WjasmFrames

/**
 * A host file whose pages come as they are read (WjASM's snap-web.js: sparseFile) has no bytes for Emscripten's mmap to
 * copy: mapped whole, it was all zeros. Here the memory is made as for an empty file, then read into. An app maps its large
 * assets: a model.
 */
function mapSparseFiles(FS, api) {
  const map = FS.mmap, MAP_PRIVATE = 2;
  FS.mmap = (stream, length, position, prot, flags) => {
    const { node } = stream, sparse = node.contents;
    if (!sparse?.sparse) return map(stream, length, position, prot, flags);
    let made;
    node.contents = null;
    try { made = map(stream, length, position, prot, flags | MAP_PRIVATE); } finally { node.contents = sparse; }
    stream.stream_ops.read(stream, new Uint8Array(api.Module.wasmMemory.buffer), made.ptr, length, position);
    return made;
  };
}

export default function motu(api) {
  const { q, mode, spike, mark, status, line } = api;
  const BRIDGE = q.has("bridge") && window.parent !== window;
  const toParent = (m, transfer) => { if (BRIDGE) window.parent.postMessage(m, "*", transfer || []); };
  // Into the JVM's standard input, in pieces its inbox holds: WjASM's api.push copies a whole text into the stdin shim's
  // inbox (64 KB, jvm_stdin_inbox_size()), and a longer one wrote past it into the JVM's memory (a picked file's piece
  // stopped the renderer: "memory access out of bounds"). 16384 UTF-16 units are at most 48 KB of UTF-8.
  const push = (text) => {
    for (let at = 0; at < text.length;) {
      let end = Math.min(text.length, at + 16384);
      if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--; // never half a surrogate pair
      api.push(text.slice(at, end));
      at = end;
    }
  };
  // HOW MUCH HAS COME DOWN, while the page loads: snap-web.js says nothing between its first step and the last byte,
  // which is most of a first visit. Each large file it reads through `body` is counted as it arrives (the snapshot's
  // parts, the JDK). Not java.wasm, as reading it here would lose the browser's compiled copy, nor the few MB of packed
  // files, which every visit asks for, the ones that download nothing included.
  // In bytes of the network: a part comes compressed, so its share of `content-length` is its share of what it holds.
  const loading = BRIDGE && mode === "restore" ? countLoading() : null;
  function countLoading() {
    const native = window.fetch, files = [], [part, total] = (q.get("snapsplit") || "").split(",").map(Number);
    const snap = q.get("snap");
    /** The size a file has once decoded where the address says it (a snapshot's part), 0 where not; null: not counted. */
    const holds = (url) => {
      if (snap && part > 0 && url.startsWith(snap + ".")) return Math.min(part, total - part * Number(url.slice(snap.length + 1)));
      return url.endsWith("/jdk.bundle.gz") ? 0 : null;
    };
    let last = 0;
    const say = (now) => {
      // A part whose size is not told yet is taken to be like the other parts; with none told, nothing is said.
      const told = files.filter((f) => f.packed), waiting = files.some((f) => !f.size);
      if (!files.length || (waiting && !told.length) || (!now && performance.now() - last < 200)) return;
      last = performance.now();
      const like = told.length ? told.reduce((n, f) => n + f.size, 0) / told.reduce((n, f) => n + f.holds, 0) : 0;
      const size = (f) => f.size || f.holds * like;
      toParent({ motuNrpProgress: {
        bytes: Math.round(files.reduce((n, f) => n + (f.holds ? Math.min(1, f.got / f.holds) * size(f) : f.got), 0)),
        total: Math.round(files.reduce((n, f) => n + size(f), 0)),
      } });
    };
    window.fetch = async (...args) => {
      const content = typeof args[0] === "string" ? holds(args[0]) : null;
      if (content === null) return native(...args);
      const file = { holds: content, size: 0, got: 0, packed: false };
      files.push(file);
      const r = await native(...args), length = Number(r.headers.get("content-length")) || 0;
      if (!r.ok || !r.body) return r;
      file.size = length || content;
      // Without an encoding, what is read is what came, whatever the address says.
      if (!r.headers.get("content-encoding") && length) file.holds = length; else file.packed = true;
      if (!file.size || !file.holds) { files.splice(files.indexOf(file), 1); return r; }
      const from = r.body.getReader();
      const counted = new ReadableStream({
        async pull(to) {
          const { done, value } = await from.read();
          if (done) { say(true); return to.close(); }
          file.got += value.byteLength;
          say(false);
          to.enqueue(value);
        },
        cancel: (why) => from.cancel(why),
      }, { highWaterMark: 0 });
      Object.defineProperty(r, "body", { value: counted });
      say(false);
      return r;
    };
    return { over() { window.fetch = native; } };
  }

  const scriptUrl = q.get("script");
  const scriptLoad = scriptUrl && mode === "restore" ? fetch(scriptUrl).then((r) => r.text()) : null;
  let onNrp = null;

  toParent({ motuNrpCredit: { text: "WjASM: OpenJDK in WebAssembly", href: "https://github.com/Scorbutics/WjASM" } });

  // Raw frames by the renderer's sequence number (frames-device.js), and the PNG the lagoon is sent: the
  // browser's own encoder, as CheerpJ's page does, not one in the JVM.
  const rawFrames = new Map();

  // Live frames drawn on the GPU (aosp-wasm/gl/SkiaWebGLOffscreen.cpp): hwui's render thread, a worker, posts
  // each as an ImageBitmap. A restored page that answers a page in this browser asks for them (not
  // `?cpu`, and WebGL2 on an OffscreenCanvas here). One per answer naming a GL frame ("gl"), in order:
  // an answer can come before its frame (hwui lets the JVM go on once the frame is synced, and draws
  // it after), and then waits for it.
  // Asked where the render thread will ask it, in a worker (a browser may have WebGL2 on its page and not
  // in a worker); answered long before the renderer asks (it asks after the restore, at its first frame).
  const GL_ASKED = BRIDGE && mode === "restore" && !q.has("cpu") && typeof OffscreenCanvas !== "undefined";
  let GL_WANTED = false;
  if (GL_ASKED) {
    const probe = new Worker(URL.createObjectURL(new Blob([
      'let ok = false; try { const gl = new OffscreenCanvas(1, 1).getContext("webgl2"); ok = !!gl; gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch {} postMessage(ok);',
    ], { type: "text/javascript" })));
    probe.onmessage = (e) => { GL_WANTED = e.data === true; probe.terminate(); };
  }
  let glLatest = null, glMade = 0, glTaken = 0, glOrder = Promise.resolve();
  // Answers waiting for their picture, oldest first: a page that has the next tick on its way while this
  // one's picture is drawn (see `pictures`) has more than one.
  const glWaiters = [];
  if (GL_ASKED) {
    const Native = window.Worker;
    const Hooked = function (...args) {
      const w = new Native(...args);
      w.addEventListener("message", (e) => {
        const d = e.data;
        if (!d || !(d.motuGLFrame || d.motuGLPixels)) return;
        // Pixels: the pipeline's fallback without the GPU. Made bitmaps in order, as frames come.
        glOrder = glOrder.then(async () => {
          const bitmap = d.motuGLFrame || await createImageBitmap(new ImageData(new Uint8ClampedArray(d.motuGLPixels), d.width, d.height));
          glLatest?.bitmap.close();
          glLatest = { bitmap, width: d.width, height: d.height };
          glMade++;
          serveGl();
        });
      });
      return w;
    };
    Hooked.prototype = Native.prototype;
    window.Worker = Hooked;
  }
  const takeGl = () => { const f = glLatest; glLatest = null; glTaken = Math.max(glTaken, glMade); return f; };
  function serveGl() {
    while (glWaiters.length && glMade >= glWaiters[0].need) { const w = glWaiters.shift(); clearTimeout(w.timer); w.ok(takeGl()); }
  }
  // The picture of the next answer that has one: the render thread's next frame, in order.
  function nextGlFrame(ms) {
    const need = ++glTaken;
    if (glMade >= need) return Promise.resolve(takeGl());
    return new Promise((ok) => {
      const w = { need, ok, timer: 0 };
      w.timer = setTimeout(() => { const i = glWaiters.indexOf(w); if (i >= 0) glWaiters.splice(i, 1); ok(takeGl()); }, ms);
      glWaiters.push(w);
    });
  }
  let canvas = null;
  async function pngOf(f) {
    const t = performance.now();
    if (!canvas || canvas.width !== f.width || canvas.height !== f.height) canvas = new OffscreenCanvas(f.width, f.height);
    canvas.getContext("2d").putImageData(new ImageData(WjasmFrames.pictureRgba(f), f.width, f.height), 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
    const out = { frame: "png", png: url.slice(url.indexOf(",") + 1), width: f.width, height: f.height };
    if (crypto.subtle) out.pngSha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
    spike.info.pngMs = (spike.info.pngMs || 0) + (performance.now() - t); spike.info.pngs = (spike.info.pngs || 0) + 1;
    return out;
  }

  // The picture as decoded pixels, moved to the page that asked for them (motu's FrameSocket says so once
  // it is ready): no PNG to encode here and decode there.
  // Made in a worker: this thread answers the JVM's file system calls (PROXY_TO_PTHREAD), and the
  // swizzle and the bitmap are some 12 ms a frame it would not answer them.
  let bitmaps = false, bitmapWorker = null, bitmapNext = 0;
  // The page takes a tick's picture apart from its answer (motu's FrameSocket says so with `bitmaps`):
  // the answer goes as soon as the JVM gives it, and the page sends the next request while the render
  // thread still draws this one's picture — the JVM's thread and the render thread work at the same time.
  let pictures = false;
  // The page composites SurfaceView layers itself (motuNrpLayers): each layer's latest buffer goes to it as a bitmap.
  // One in the making at a time for a layer, the newest waiting behind it: a producer faster than the page loses
  // frames here, never queues them.
  let layers = false;
  const layerMaking = new Map(); // id -> the record waiting for the one being made, or null
  function layerFrame(f) {
    if (!layers || !bitmaps) return;
    if (layerMaking.has(f.seq)) { layerMaking.set(f.seq, f); return; }
    layerMaking.set(f.seq, null);
    const make = (r) => bitmapOf(r).then((bitmap) => {
      toParent({ motuNrpLayer: { id: r.seq, width: r.width, height: r.height }, motuNrpBitmap: bitmap }, [bitmap]);
      const next = layerMaking.get(r.seq);
      if (next) { layerMaking.set(r.seq, null); return make(next); }
      layerMaking.delete(r.seq);
    }, () => layerMaking.delete(r.seq));
    make(f);
  }
  const bitmapWaiting = new Map();
  const BITMAP_WORKER = `onmessage = async (e) => {
    const { id, kind, width, height, buffer, offset, opaque } = e.data;
    const words = new Uint32Array(buffer, offset, width * height);
    // An opaque layer's alpha means nothing (a device's compositor ignores it): 255.
    const a = opaque ? 0xff000000 : 0;
    for (let i = 0; i < words.length; i++) { const v = words[i]; words[i] = (v & 0xff00ff00) | ((v >>> 16) & 0xff) | ((v & 0xff) << 16) | a; }
    if (kind === 4) {
      // As the bitmap holds it, premultiplied: unpremultiplied where partly transparent.
      const px = new Uint8Array(buffer, offset, width * height * 4);
      for (let i = 0; i < words.length; i++) {
        const a = words[i] >>> 24;
        if (a === 255 || a === 0) continue;
        const j = i * 4, k = 255 / a;
        px[j] = Math.min(255, Math.round(px[j] * k)); px[j + 1] = Math.min(255, Math.round(px[j + 1] * k)); px[j + 2] = Math.min(255, Math.round(px[j + 2] * k));
      }
    }
    const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(buffer, offset, width * height * 4), width, height));
    postMessage({ id, bitmap }, [bitmap]);
  };`;
  function bitmapOf(f) {
    const t = performance.now();
    if (!bitmapWorker) {
      bitmapWorker = new Worker(URL.createObjectURL(new Blob([BITMAP_WORKER], { type: "text/javascript" })));
      bitmapWorker.onmessage = (e) => { const w = bitmapWaiting.get(e.data.id); bitmapWaiting.delete(e.data.id); w && w(e.data.bitmap); };
    }
    // The record's own copy goes to the worker whole when the pixels are all of it; else a copy of them.
    const px = f.pixels.byteLength + 24 === f.pixels.buffer.byteLength && f.pixels.byteOffset === 24 ? f.pixels : f.pixels.slice();
    const id = ++bitmapNext;
    return new Promise((ok) => {
      bitmapWaiting.set(id, (bitmap) => {
        spike.info.bitmapMs = (spike.info.bitmapMs || 0) + (performance.now() - t); spike.info.bitmaps = (spike.info.bitmaps || 0) + 1;
        ok(bitmap);
      });
      bitmapWorker.postMessage({ id, kind: f.kind, width: f.width, height: f.height, buffer: px.buffer, offset: px.byteOffset, opaque: f.kind === 8 }, [px.buffer]);
    });
  }

  // The bridge: each request goes in under a sequence number of this page's (the renderer has answered the
  // snapshot's own requests already), and its answers go back under the page's.
  function bridge() {
    const theirs = new Map();
    let ours = 1000;
    // In order: an answer whose picture is being encoded holds back the ones after it.
    let inOrder = Promise.resolve(), picturesInOrder = Promise.resolve();
    onNrp = (m) => {
      if (!theirs.has(m.seq)) return;
      const { seq, type } = theirs.get(m.seq);
      if (m.type !== "event") theirs.delete(m.seq);
      const raw = m.type !== "event" && (m.frame === "rgba" || m.frame === "raw") ? rawFrames.get(m.seq) : null;
      const gl = m.type !== "event" && m.frame === "gl";
      if (raw) rawFrames.delete(m.seq);
      inOrder = inOrder
        .then(async () => {
          if (gl && pictures && type === "tick") {
            // Its picture follows on its own (in order), when the render thread has drawn it.
            const f = nextGlFrame(2000);
            picturesInOrder = picturesInOrder.then(() => f).then((f) => {
              if (f) toParent({ motuNrpPicture: { seq, width: f.width, height: f.height }, motuNrpBitmap: f.bitmap }, [f.bitmap]);
            });
            return toParent({ motuNrp: JSON.stringify({ ...m, frame: "follows", seq }) });
          }
          if (gl) {
            const f = await nextGlFrame(2000);
            if (f) return toParent({ motuNrp: JSON.stringify({ ...m, frame: "bitmap", width: f.width, height: f.height, seq }), motuNrpBitmap: f.bitmap }, [f.bitmap]);
            return toParent({ motuNrp: JSON.stringify({ ...m, frame: "none", seq }) }); // the page keeps what it shows
          }
          if (raw && bitmaps) {
            const bitmap = await bitmapOf(raw);
            return toParent({ motuNrp: JSON.stringify({ ...m, frame: "bitmap", width: raw.width, height: raw.height, seq }), motuNrpBitmap: bitmap }, [bitmap]);
          }
          toParent({ motuNrp: JSON.stringify({ ...m, ...(raw ? await pngOf(raw) : {}), seq }) });
        })
        .catch((e) => toParent({ motuNrp: JSON.stringify({ type: "error", seq, code: 2, message: "WjASM: " + (e && e.message || e) }) }));
    };
    addEventListener("message", (e) => {
      if (e.source === window.parent && e.data?.motuNrpBitmaps === true) { bitmaps = true; pictures = e.data.motuNrpPictures === true; layers = e.data.motuNrpLayers === true; return; }
      if (e.source !== window.parent || typeof e.data?.motuNrp !== "string") return;
      const msg = JSON.parse(e.data.motuNrp);
      const s = ++ours;
      theirs.set(s, { seq: msg.seq, type: msg.type });
      push(JSON.stringify({ ...msg, seq: s }) + "\n");
    });
    toParent({ motuNrpProgress: { step: "screen", at: Math.round(performance.now()) } });
    toParent({ motuNrpReady: true });
    status("bridge: answering the page that framed this one");
  }

  // A script: one message at a time, the next once the renderer has answered (mark "seq<n>").
  function play(script) {
    let at = 0, waiting = null;
    spike.answers = [];
    const next = () => {
      if (at >= script.length) return;
      const l = script[at++];
      waiting = JSON.parse(l).seq;
      push(l + "\n");
    };
    onNrp = (m) => {
      if (m.seq !== waiting) return;
      mark("seq" + m.seq);
      spike.answers.push(m);
      waiting = null;
      if (m.semantics) line("SEMANTICS seq " + m.seq + ": " + m.semantics.text.replace(/\n/g, " | "));
      if (m.png) {
        // Phase 4: the frame Skia drew (CPU raster, PNG in the reply) onto the page's canvas; mark
        // "frame<n>" once it is on screen, and hash the canvas pixels so restores compare by what shows.
        const seq = m.seq, png = m.png;
        delete m.png;
        (async () => {
          const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
          const canvas = document.getElementById("frame");
          canvas.width = bmp.width; canvas.height = bmp.height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(bmp, 0, 0);
          await new Promise(requestAnimationFrame);
          mark("frame" + seq);
          const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
          const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", px)), (b) => b.toString(16).padStart(2, "0")).join("");
          (spike.frames = spike.frames || []).push({ seq, width: bmp.width, height: bmp.height, pngSha256: m.pngSha256, canvasSha256: sha });
        })().catch((e) => console.error(e));
      }
      next();
    };
    next();
  }

  return {
    stdin: BRIDGE || !!scriptLoad,
    progress(step, info) {
      if (step !== "runtime") loading?.over();
      toParent({ motuNrpProgress: { step, ...info, at: Math.round(performance.now()) } });
    },
    preRun(FS) {
      mapSparseFiles(FS, api);
      // /dev/motu-frames: a renderer on the page transport (PAGE=1) writes its frames there, raw; the
      // answer that names one follows (frame "rgba" / "raw"), and gets the picture made here.
      WjasmFrames.frameDevice(FS, (f) => { if (f.kind === 8 || f.kind === 9) layerFrame(f); else rawFrames.set(f.seq, f); });
      // The lagoon page composites SurfaceView layers itself when it says so (motuNrpLayers): their buffers then
      // come here as their producers post them, and go to it as bitmaps, apart from any answer.
      WjasmFrames.layersDevice(FS, () => layers);
      WjasmFrames.glDevice(FS, () => {
        const Module = api.Module;
        // In the program, or in the Android runtime linked as a library of its own (WjASM's snapSymbol).
        const arm = Module._motu_webgl_arm ?? Module.snapSymbol?.("motu_webgl_arm");
        const yes = GL_WANTED && bitmaps && typeof arm === "function";
        // `wjasm-gl` = "raster" in this origin's storage: the pipeline's fallback without the GPU, to test it.
        let raster = false; try { raster = localStorage.getItem("wjasm-gl") === "raster"; } catch {}
        if (yes) arm(raster ? 2 : 1);
        spike.info.gl = yes;
        // Why not, when not: the CPU draws the same screen, only slower, so nothing else would tell.
        if (!yes) spike.info.glWhy = !GL_ASKED ? "not asked for" : !bitmaps ? "the page takes no bitmaps" : !GL_WANTED ? "no WebGL2 in a worker" : "the engine has no motu_webgl_arm";
        return yes;
      });
    },
    // Part of the app's files, not here yet, was fetched while the renderer waited: the page can say so.
    fetched: (bytes) => toParent({ motuNrpProgress: { fetched: bytes } }),
    // A bridge's answers carry its frames (PNG in base64): not kept, not shown.
    hide: (s) => BRIDGE && s.startsWith("NRP "),
    line(s) {
      if (onNrp && s.startsWith("NRP ")) { try { onNrp(JSON.parse(s.slice(4))); } catch (e) { console.error(e); } }
    },
    restored() {
      if (BRIDGE) return bridge();
      if (scriptLoad) scriptLoad.then((text) => play(text.split("\n").filter((l) => l.trim() && !l.startsWith("!"))))
        .catch((e) => api.finish(-1, "script " + scriptUrl + ": " + (e && e.message || e)));
    },
    finish: (code, error) => toParent({ motuNrpFailed: error ? String(error).slice(0, 300) : `the JVM exited with ${code}` }),
  };
}
