// /dev/motu-frames: where the renderer's page transport (robo/page-patches PageBridge.java, PAGE=1) writes
// its frames, raw. Registered on WjASM by motu's plugins for its Node runner (robo/nrp-node.js) and its page (page/motu.js)
// before the JVM runs or resumes. A write reaches this JS synchronously (Emscripten runs file system calls
// on the main thread); the bytes are copied out of the JVM's memory at once.
//
// A record: "MFRM" kind seq width height length (little-endian 32-bit ints), then `length` bytes of
// pixels, 4 per pixel, B G R A in memory. Kind 1: a picture a reply names (unpremultiplied); 2 and 3: a
// live frame (premultiplied, the window is opaque). Kind 4: a picture a reply names as its bitmap holds
// it, B G R A, premultiplied (one copy in the JVM; `pictureRgba` swizzles and unpremultiplies). 8 and 9: a
// SurfaceView layer's buffer, its id in place of the sequence number (written by its producer's thread,
// whenever it posts one), 8 when its queue is opaque (its alpha means nothing). A record may come in
// several writes: its head, then its pixels, as PageBridge writes kind 4.
(function (root) {
  "use strict";
  const MAGIC = 0x4d52464d, HEAD = 24;

  function frameDevice(FS, onFrame) {
    let pending = null; // bytes of a record not complete yet
    // A record whose head has come: its bytes, filled as the writes come, allocated once.
    let record = null, filled = 0;
    const take = (bytes) => {
      let at = 0;
      while (bytes.length - at >= HEAD) {
        const v = new DataView(bytes.buffer, bytes.byteOffset + at);
        if (v.getUint32(0, true) !== MAGIC) throw new Error("/dev/motu-frames: not a frame record");
        const n = v.getUint32(20, true);
        if (bytes.length - at < HEAD + n) break;
        onFrame({ kind: v.getUint32(4, true), seq: v.getInt32(8, true), width: v.getUint32(12, true), height: v.getUint32(16, true),
          pixels: bytes.subarray(at + HEAD, at + HEAD + n) });
        at += HEAD + n;
      }
      pending = at < bytes.length ? bytes.slice(at) : null;
    };
    const dev = FS.makedev(64, 7);
    FS.registerDevice(dev, {
      read: () => 0,
      write(stream, buffer, offset, length) {
        const from = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length);
        // The rest of a record whose head came alone: straight into its own bytes.
        if (record) {
          const n = Math.min(length, record.length - filled);
          record.set(from.subarray(0, n), filled);
          filled += n;
          if (filled === record.length) { const r = record; record = null; take(r); }
          if (n < length) take(from.slice(n));
          return length;
        }
        if (!pending && length === HEAD) {
          const v = new DataView(from.buffer, from.byteOffset);
          if (v.getUint32(0, true) === MAGIC && v.getUint32(20, true) > 0) {
            record = new Uint8Array(HEAD + v.getUint32(20, true));
            record.set(from);
            filled = HEAD;
            return length;
          }
        }
        // A copy: `buffer` is the JVM's own memory.
        const chunk = from.slice();
        if (!pending) take(chunk);
        else {
          const all = new Uint8Array(pending.length + chunk.length);
          all.set(pending);
          all.set(chunk, pending.length);
          take(all);
        }
        return length;
      },
    });
    if (!FS.analyzePath("/dev").exists) FS.mkdir("/dev");
    if (!FS.analyzePath("/dev/motu-frames").exists) FS.mkdev("/dev/motu-frames", dev);
  }

  // /dev/motu-gl: asked by the renderer (PageBridge.liveOnCanvas) just before it makes the live view's
  // renderer. One byte, "1" when that renderer draws on the GPU (aosp-wasm/gl/SkiaWebGLOffscreen.cpp), else
  // "0"; `ask` decides, and arms the pipeline when it says yes (the next renderer made takes it).
  function glDevice(FS, ask) {
    const dev = FS.makedev(64, 8);
    FS.registerDevice(dev, {
      read(stream, buffer, offset, length) {
        if (stream.motuAnswered || length < 1) return 0;
        stream.motuAnswered = true;
        buffer[offset] = ask() ? 0x31 : 0x30;
        return 1;
      },
      write: () => 0,
    });
    if (!FS.analyzePath("/dev").exists) FS.mkdir("/dev");
    if (!FS.analyzePath("/dev/motu-gl").exists) FS.mkdev("/dev/motu-gl", dev);
  }

  // /dev/motu-layers: asked by the renderer (PageBridge.layers) when it makes its first SurfaceView layer. "1" when
  // the page composites layers itself (their buffers then come as records of kind 4), else "0".
  function layersDevice(FS, ask) {
    const dev = FS.makedev(64, 9);
    FS.registerDevice(dev, {
      read(stream, buffer, offset, length) {
        if (stream.motuAnswered || length < 1) return 0;
        stream.motuAnswered = true;
        buffer[offset] = ask() ? 0x31 : 0x30;
        return 1;
      },
      write: () => 0,
    });
    if (!FS.analyzePath("/dev").exists) FS.mkdir("/dev");
    if (!FS.analyzePath("/dev/motu-layers").exists) FS.mkdev("/dev/motu-layers", dev);
  }

  // B G R A in memory -> R G B A, for ImageData.
  function toRgba(pixels) {
    const words = pixels.byteOffset % 4 === 0 ? new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length / 4)
      : new Uint32Array(pixels.slice().buffer);
    const out = new Uint8ClampedArray(words.length * 4), o32 = new Uint32Array(out.buffer);
    for (let i = 0; i < words.length; i++) {
      const v = words[i];
      o32[i] = (v & 0xff00ff00) | ((v >>> 16) & 0xff) | ((v & 0xff) << 16);
    }
    return out;
  }

  // R G B A, premultiplied -> unpremultiplied, in place (ImageData's). Opaque and clear pixels stay.
  function unpremultiply(rgba) {
    const words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4);
    for (let i = 0; i < words.length; i++) {
      const a = words[i] >>> 24;
      if (a === 255 || a === 0) continue;
      const j = i * 4, k = 255 / a;
      rgba[j] = Math.min(255, Math.round(rgba[j] * k));
      rgba[j + 1] = Math.min(255, Math.round(rgba[j + 1] * k));
      rgba[j + 2] = Math.min(255, Math.round(rgba[j + 2] * k));
    }
    return rgba;
  }

  // A picture a reply names (kind 1 or 4) as ImageData's bytes: R G B A, unpremultiplied.
  function pictureRgba(f) {
    const rgba = toRgba(f.pixels);
    return f.kind === 4 ? unpremultiply(rgba) : rgba;
  }

  const api = { frameDevice, glDevice, layersDevice, toRgba, unpremultiply, pictureRgba };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.WjasmFrames = api;
})(typeof self !== "undefined" ? self : this);
