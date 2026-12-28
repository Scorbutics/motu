// Reads one frame of OpenSwiftUI's flat binary display list (Docs/BinaryDisplayList.md in the engine,
// version 1) into plain objects. Decoding is part of what a frame costs in the browser, so it is timed
// with the drawing.
const NONE = 0xffffffff;

function decode(buffer, byteOffset = 0, byteLength = buffer.byteLength - byteOffset) {
  const v = new DataView(buffer, byteOffset, byteLength);
  const u8 = new Uint8Array(buffer, byteOffset, byteLength);
  if (u8[0] !== 0x4f || u8[1] !== 0x53 || u8[2] !== 0x44 || u8[3] !== 0x4c) throw new Error('not an OSDL buffer');
  const version = v.getUint16(4, true);
  // Version 2: 64-byte glyph runs (a font at 56) and 40-byte shadows (their own clips at 32), read as version 1's fields.
  if (version !== 1 && version !== 2) throw new Error(`OSDL version ${version}`);
  const glyphSize = version === 1 ? 56 : 64, shadowSize = version === 1 ? 32 : 40;
  const header = v.getUint16(6, true);
  const width = v.getFloat64(8, true), height = v.getFloat64(16, true), scale = v.getFloat64(24, true);
  const [nItems, nRuns, nGrads, nStops, nClips, nShadows, nNumbers, nStrings, nStringBytes, total] =
    [32, 36, 40, 44, 48, 52, 56, 60, 64, 68].map((o) => v.getUint32(o, true));
  if (total !== byteLength) throw new Error(`OSDL size ${total}, buffer ${byteLength}`);

  let at = header;
  const section = (size) => { const start = at; at += size; return start; };
  const numbersAt = section(nNumbers * 8);
  const itemsAt = section(nItems * 96);
  const runsAt = section(nRuns * glyphSize);
  const gradsAt = section(nGrads * 80);
  const stopsAt = section(nStops * 24);
  const shadowsAt = section(nShadows * shadowSize);
  const clipsAt = section(nClips * 8);
  const offsetsAt = section((nStrings + 1) * 4);
  const bytesAt = at;

  const numbers = new Float64Array(nNumbers);
  for (let i = 0; i < nNumbers; i++) numbers[i] = v.getFloat64(numbersAt + i * 8, true);
  const list = (o) => { const first = v.getUint32(o, true), count = v.getUint32(o + 4, true); return Array.from(numbers.subarray(first, first + count)); };
  const strings = new Array(nStrings);
  const text = new TextDecoder();
  const str = (o) => {
    const i = v.getUint32(o, true);
    if (i === NONE) return null;
    if (strings[i] === undefined) {
      const a = v.getUint32(offsetsAt + i * 4, true), b = v.getUint32(offsetsAt + (i + 1) * 4, true);
      strings[i] = text.decode(u8.subarray(bytesAt + a, bytesAt + b));
    }
    return strings[i];
  };
  const rgba = (o) => [v.getFloat32(o, true), v.getFloat32(o + 4, true), v.getFloat32(o + 8, true), v.getFloat32(o + 12, true)];

  const runs = [];
  for (let i = 0; i < nRuns; i++) {
    const o = runsAt + i * glyphSize, bits = v.getUint8(o + 36);
    runs.push({ x: v.getFloat64(o, true), baseline: v.getFloat64(o + 8, true), size: v.getFloat64(o + 16, true),
      weight: v.getFloat64(o + 24, true), text: str(o + 32), italic: !!(bits & 1), color: bits & 2 ? rgba(o + 40) : null });
  }
  const stops = [];
  for (let i = 0; i < nStops; i++) { const o = stopsAt + i * 24; stops.push({ location: v.getFloat64(o, true), color: rgba(o + 8) }); }
  const gradients = [];
  for (let i = 0; i < nGrads; i++) {
    const o = gradsAt + i * 80, f = v.getUint16(o + 2, true);
    const first = v.getUint32(o + 4, true), count = v.getUint32(o + 8, true);
    gradients.push({ kind: v.getUint8(o), stops: stops.slice(first, first + count),
      start: f & 1 ? list(o + 16) : null, end: f & 2 ? list(o + 24) : null, center: f & 4 ? list(o + 32) : null,
      startRadius: v.getFloat64(o + 40, true), endRadius: v.getFloat64(o + 48, true), aspect: f & 32 ? v.getFloat64(o + 56, true) : 1,
      startAngle: v.getFloat64(o + 64, true), endAngle: v.getFloat64(o + 72, true) });
  }
  const shadows = [];
  for (let i = 0; i < nShadows; i++) { const o = shadowsAt + i * shadowSize; shadows.push({ color: rgba(o), radius: v.getFloat64(o + 16, true), offset: list(o + 24) }); }
  const clips = [];
  for (let i = 0; i < nClips; i++) { const o = clipsAt + i * 8, b = v.getUint8(o + 4); clips.push({ path: str(o), evenOdd: (b & 1) && (b & 2) }); }

  const items = [];
  for (let i = 0; i < nItems; i++) {
    const o = itemsAt + i * 96, f = v.getUint16(o + 2, true);
    const runFirst = v.getUint32(o + 64, true), runCount = v.getUint32(o + 68, true);
    const clipFirst = v.getUint32(o + 72, true), clipCount = v.getUint32(o + 76, true);
    const g = v.getUint32(o + 80, true), s = v.getUint32(o + 84, true);
    items.push({
      kind: v.getUint8(o), outline: f & 4096 ? v.getUint8(o + 1) : 0, opacity: v.getFloat32(o + 4, true),
      color: f & 1 ? rgba(o + 16) : null, cornerRadius: f & 2 ? v.getFloat64(o + 32, true) : 0, frame: list(o + 40),
      path: f & 16 ? str(o + 52) : null, evenOdd: !!(f & 32) && !!(f & 64), image: f & 2048 ? str(o + 60) : null,
      runs: f & 8 ? runs.slice(runFirst, runFirst + runCount) : null,
      clips: f & 256 ? clips.slice(clipFirst, clipFirst + clipCount) : null,
      gradient: g === NONE ? null : gradients[g], shadow: s === NONE ? null : shadows[s],
    });
  }
  return { width, height, scale, items };
}

/** The frames of a scenario as the server sends them: u32 count, then for each a u32 length and its bytes. */
function frames(buffer) {
  const v = new DataView(buffer);
  const count = v.getUint32(0, true);
  const out = [];
  let at = 4;
  for (let i = 0; i < count; i++) {
    const length = v.getUint32(at, true);
    out.push([at + 4, length]);
    at += 4 + length;
  }
  return out;
}

self.OSDL = { decode, frames };
