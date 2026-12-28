// The binary display list of OpenSwiftUI's headless renderer (the fork's Docs/BinaryDisplayList.md),
// read into plain objects: the same fields as _HeadlessSnapshot's JSON.
const MAGIC = [0x4f, 0x53, 0x44, 0x4c]; // "OSDL"
// Version 2 added a glyph run's font (64-byte runs) and a shadow's own clips (40-byte shadows);
// version 3 a turned or scaled item's placement, and what is seen, blurred, through one (a bar's background);
// version 4 a list of parts, each with its tag, for these and for the tone, projection, blur and blends of an item.
const SIZES_BY_VERSION = {
  1: { header: 72, item: 96, glyph: 56, gradient: 80, stop: 24, shadow: 32, clip: 8 },
  2: { header: 72, item: 96, glyph: 64, gradient: 80, stop: 24, shadow: 40, clip: 8 },
  3: { header: 72, item: 96, glyph: 64, gradient: 80, stop: 24, shadow: 40, clip: 8 },
  4: { header: 72, item: 96, glyph: 64, gradient: 80, stop: 24, shadow: 40, clip: 8 },
};
const KINDS = ['fill', 'text', 'image', 'other', 'backdrop'];
const OUTLINES = ['rect', 'roundedRect', 'ellipse', 'path'];
const GRADIENTS = ['linear', 'radial', 'angular'];
const NONE = 0xffffffff;
const F = { color: 1, cornerRadius: 2, text: 4, glyphs: 8, path: 16, hasEvenOdd: 32, evenOdd: 64, gradient: 128,
  clips: 256, shadow: 512, symbol: 1024, image: 2048, outline: 4096, placement: 8192, backdrop: 16384 };
const G = { start: 1, end: 2, center: 4, startRadius: 8, endRadius: 16, aspect: 32, startAngle: 64, endAngle: 128 };

/** What an item's parts say, by their tag (Docs/BinaryDisplayList.md); a run's lines (8) are drawn as fills of their own. */
const PARTS = {
  1: (item, v) => { item.placement = { matrix: v.slice(0, 6), size: v.slice(6, 8) }; },
  2: (item, v) => { item.backdrop = { blur: v[0], saturation: v[1], ...(v.length > 2 ? { curve: v.slice(2) } : {}) }; },
  3: (item, v) => { item.tone = v; },
  4: (item, v) => { item.isUnsmoothed = v[0] === 1; },
  5: (item, v) => { item.projection = { around: v[0], matrix: v.slice(1) }; },
  6: (item, v) => { item.blur = { id: v[0], radius: v[1], around: v[2] }; },
  7: (item, v) => { item.blends = Array.from({ length: v.length / 3 }, (_, i) => ({ id: v[3 * i], mode: v[3 * i + 1], around: v[3 * i + 2] })); },
};

/** @param {Uint8Array} bytes one frame's buffer */
export function decodeDisplayList(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) throw new Error('not a display list');
  const version = view.getUint16(4, true);
  const SIZES = SIZES_BY_VERSION[version];
  if (!SIZES) throw new Error(`display list version ${version}`);
  const headerSize = view.getUint16(6, true);
  const u32 = (o) => view.getUint32(o, true);
  const f64 = (o) => view.getFloat64(o, true);
  const f32 = (o) => view.getFloat32(o, true);
  const counts = Array.from({ length: 9 }, (_, i) => u32(32 + i * 4));
  if (u32(68) !== bytes.byteLength) throw new Error('truncated display list');
  const [items, glyphs, gradients, stops, clips, shadows, numbers, strings, stringBytes] = counts;
  let at = headerSize;
  const section = (size) => { const start = at; at += size; return start; };
  const s = {
    numbers: section(numbers * 8), items: section(items * SIZES.item), glyphs: section(glyphs * SIZES.glyph),
    gradients: section(gradients * SIZES.gradient), stops: section(stops * SIZES.stop),
    shadows: section(shadows * SIZES.shadow), clips: section(clips * SIZES.clip),
    stringOffsets: section((strings + 1) * 4), stringBytes: section(stringBytes),
  };
  const text = new TextDecoder();
  const stringTable = Array.from({ length: strings }, (_, i) =>
    text.decode(bytes.subarray(s.stringBytes + u32(s.stringOffsets + i * 4), s.stringBytes + u32(s.stringOffsets + (i + 1) * 4))));
  const string = (o) => { const i = u32(o); return i === NONE ? undefined : stringTable[i]; };
  const list = (o) => { const first = u32(o), count = u32(o + 4); return Array.from({ length: count }, (_, i) => f64(s.numbers + (first + i) * 8)); };
  const rgba = (o) => ({ red: f32(o), green: f32(o + 4), blue: f32(o + 8), alpha: f32(o + 12) });
  const clipList = (first, count) => Array.from({ length: count }, (_, k) => {
    const c = s.clips + (first + k) * SIZES.clip;
    const e = bytes[c + 4];
    return { path: string(c), ...((e & 1) !== 0 ? { evenOdd: (e & 2) !== 0 } : {}) };
  });

  const out = { width: f64(8), height: f64(16), scale: f64(24), items: [] };
  for (let i = 0; i < items; i++) {
    const o = s.items + i * SIZES.item;
    const flags = view.getUint16(o + 2, true);
    const has = (f) => (flags & f) !== 0;
    const item = { kind: KINDS[bytes[o]], frame: list(o + 40), identity: Number(view.getBigInt64(o + 8, true)), opacity: f32(o + 4) };
    if (has(F.outline)) item.outline = OUTLINES[bytes[o + 1]];
    if (has(F.color)) item.color = rgba(o + 16);
    if (has(F.cornerRadius)) item.cornerRadius = f64(o + 32);
    if (has(F.text)) item.text = string(o + 48);
    if (has(F.path)) item.path = string(o + 52);
    if (has(F.symbol)) item.symbol = string(o + 56);
    if (has(F.image)) item.image = string(o + 60);
    if (has(F.hasEvenOdd)) item.evenOdd = has(F.evenOdd);
    if (has(F.glyphs)) {
      const first = u32(o + 64), count = u32(o + 68);
      item.glyphs = Array.from({ length: count }, (_, k) => {
        const g = s.glyphs + (first + k) * SIZES.glyph;
        const gf = bytes[g + 36];
        return { x: f64(g), baseline: f64(g + 8), pointSize: f64(g + 16), weight: f64(g + 24), text: string(g + 32),
          italic: (gf & 1) !== 0, ...((gf & 2) !== 0 ? { color: rgba(g + 40) } : {}),
          ...(version >= 2 && (gf & 4) !== 0 ? { font: string(g + 56) } : {}) };
      });
    }
    if (has(F.clips)) {
      const first = u32(o + 72), count = u32(o + 76);
      item.clips = clipList(first, count);
    }
    if (has(F.gradient)) {
      const g = s.gradients + u32(o + 80) * SIZES.gradient;
      const gf = view.getUint16(g + 2, true);
      const first = u32(g + 4), count = u32(g + 8);
      const gradient = { kind: GRADIENTS[bytes[g]], stops: Array.from({ length: count }, (_, k) => {
        const st = s.stops + (first + k) * SIZES.stop;
        return { location: f64(st), color: rgba(st + 8) };
      }) };
      if (gf & G.start) gradient.start = list(g + 16);
      if (gf & G.end) gradient.end = list(g + 24);
      if (gf & G.center) gradient.center = list(g + 32);
      if (gf & G.startRadius) gradient.startRadius = f64(g + 40);
      if (gf & G.endRadius) gradient.endRadius = f64(g + 48);
      if (gf & G.aspect) gradient.aspect = f64(g + 56);
      if (gf & G.startAngle) gradient.startAngle = f64(g + 64);
      if (gf & G.endAngle) gradient.endAngle = f64(g + 72);
      item.gradient = gradient;
    }
    if (has(F.shadow)) {
      const sh = s.shadows + u32(o + 84) * SIZES.shadow;
      item.shadow = { color: rgba(sh), radius: f64(sh + 16), offset: list(sh + 24) };
      // The clips that shape the caster, not the shadow (version 2).
      if (version >= 2 && u32(sh + 32) !== NONE) item.shadow.clips = clipList(u32(sh + 32), u32(sh + 36));
    }
    if (version >= 4) {
      const values = list(o + 88);
      for (let i = 0; i < values.length; i += 2 + values[i + 1]) PARTS[values[i]]?.(item, values.slice(i + 2, i + 2 + values[i + 1]));
    } else if (version === 3 && (has(F.placement) || has(F.backdrop))) {
      const values = list(o + 88);
      if (has(F.placement)) item.placement = { matrix: values.slice(0, 6), size: values.slice(6, 8) };
      if (has(F.backdrop)) { const [blur, saturation] = values.slice(-2); item.backdrop = { blur, saturation }; }
    }
    out.items.push(item);
  }
  return out;
}
