#!/usr/bin/env node
// Compares what the Linux engine answered with what the iOS oracle answered, frame by frame: the
// score the engine is improved against (step 3 of "motu for iOS without a Mac").
//
//   node compare.mjs <oracle.jsonl> <linux.jsonl> [--json] [--diffs <dir>] [--cache <file>]
//
// --cache keeps each frame's score in <file>, keyed by what both answers hold (and this script's own
// text): a frame neither side changed is not decoded again. The local loop's (oracle/local.sh); a
// score with a cache is the score without one.
// --diffs writes, per matched frame, <dir>/<n>-<island>.png: the oracle, the Linux frame, and where
// they differ (red over the oracle, faded), side by side.
//
// Both files are renderer recordings (MOTU_RECORD): `{conn, request, replies}` per line. A frame is
// matched to the oracle's by WHAT it shows, not by when it was asked: the island (target), its place
// in a screen (root and param), and its seed once every `keys` before it is applied. Slot names are
// random per page, so they cannot match.
//
// Per matched frame: the size (an island's own frame; in a screen, its place), where its place sits,
// and its text nodes: matched by text, in order; their bounds compared. Device pixels throughout.
// And its pixels: the share of the frame (over what both frames cover, each laid over white) whose
// colour differs by more than 32/255 in some channel. Meaningful once both sides draw with one font
// (the oracle's lab build).
//
// Its pixels leave out the SYMBOL ZONE: the boxes of the SF Symbols the Linux frame draws (its inspect
// children with a `symbol`, grown by a device pixel for antialiasing). SF Symbols are not open, so
// Linux lays each out in the box measured on the oracle and draws an open-licence stand-in inside
// (examples/ios-samples/symbols); what is in the box differs by licence, not by the engine. The box
// itself is still compared: the symbol's accessibility bounds, and everything laid out around it.
// A frame is PIXEL-PERFECT within tolerance when, outside the symbol zone and the TEXT BAND (the
// boxes of the texts the Linux frame draws, grown by --text-band device pixels, 2 by default), at
// most 0.05% of its pixels differ: CoreText and FreeType antialias one glyph differently, and a
// nearly level edge a tenth of a pixel off tips a run of pixels past the threshold.
// Exits 0 when it could compare (a score, good or bad), 2 when it could not (nothing matched).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { frames } from './recording.mjs';

const argv = process.argv.slice(2);
const diffsAt = argv.indexOf('--diffs');
const diffsDir = diffsAt >= 0 ? argv[diffsAt + 1] : null;
const cacheAt = argv.indexOf('--cache');
const cachePath = cacheAt >= 0 ? argv[cacheAt + 1] : null;
const valued = new Set(['--diffs', '--text-band', '--cache'].map((f) => argv.indexOf(f) + 1).filter((i) => i > 0));
const [oraclePath, linuxPath] = argv.filter((a, i) => !a.startsWith('--') && !valued.has(i));
const asJson = argv.includes('--json');
const bandAt = argv.indexOf('--text-band');
/** Device pixels the text band reaches past a text node's bounds. */
const textBand = bandAt >= 0 ? Number(argv[bandAt + 1]) : 2;
/**
 * A frame's pixels pass when, outside the text band and the symbol zone, at most this share (%)
 * differs. What is left there is antialiasing: a nearly level edge a tenth of a device pixel off
 * tips a run of its pixels past 32/255 (TimingCurves' curve, oracle run 49957679281: 0.024%).
 */
const pixelTolerancePct = 0.05;
// Run as a command, it compares; imported (oracle/agreement/score.mjs), it only lends its measures.
const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && (!oraclePath || !linuxPath)) {
  console.error('usage: compare.mjs <oracle.jsonl> <linux.jsonl> [--json]');
  process.exit(2);
}

/** A PNG (8 bits a channel, not interlaced) as RGB over white: {width, height, rgb}; null otherwise. */
export function decodePng(buf) {
  if (!buf || buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let at = 8;
  let width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32BE(at);
    const kind = buf.toString('latin1', at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + len);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]; type = data[9]; interlace = data[12];
    } else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    at += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[type];
  if (depth !== 8 || !channels || interlace) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let x = 0; x < stride; x++) {
      let v = raw[src + x];
      if (filter !== 0) {
        const a = x >= channels ? px[row + x - channels] : 0;
        const b = y > 0 ? px[up + x] : 0;
        if (filter === 1) v += a;
        else if (filter === 2) v += b;
        else if (filter === 3) v += (a + b) >> 1;
        else if (filter === 4) {
          const c = x >= channels && y > 0 ? px[up + x - channels] : 0;
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
      }
      px[row + x] = v & 0xff;
    }
  }
  const rgb = Buffer.alloc(width * height * 3);
  const over = (v, al) => Math.round((v * al + 255 * (255 - al)) / 255);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    if (channels >= 3) {
      const al = channels === 4 ? px[j + 3] : 255;
      if (al === 255) { rgb[i * 3] = px[j]; rgb[i * 3 + 1] = px[j + 1]; rgb[i * 3 + 2] = px[j + 2]; }
      else { rgb[i * 3] = over(px[j], al); rgb[i * 3 + 1] = over(px[j + 1], al); rgb[i * 3 + 2] = over(px[j + 2], al); }
    } else {
      const g = over(px[j], channels === 2 ? px[j + 1] : 255);
      rgb[i * 3] = g; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = g;
    }
  }
  return { width, height, rgb };
}

/**
 * The share (%) of pixels, over what both images cover outside `zones` (device-pixel rects
 * [x, y, w, h]), differing by more than 32/255 in a channel.
 */
export function pixelDiff(a, b, zones = []) {
  if (!a || !b) return null;
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  if (!w || !h) return null;
  const masked = new Uint8Array(w * h);
  for (const [zx, zy, zw, zh] of zones) {
    for (let y = Math.max(0, zy); y < Math.min(h, zy + zh); y++) masked.fill(1, y * w + Math.max(0, zx), y * w + Math.max(0, Math.min(w, zx + zw)));
  }
  let differ = 0, counted = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (masked[y * w + x]) continue;
      counted++;
      const i = (y * a.width + x) * 3, j = (y * b.width + x) * 3;
      if (Math.abs(a.rgb[i] - b.rgb[j]) > 32 || Math.abs(a.rgb[i + 1] - b.rgb[j + 1]) > 32 || Math.abs(a.rgb[i + 2] - b.rgb[j + 2]) > 32) differ++;
    }
  }
  return counted ? (differ / counted) * 100 : null;
}

/** The symbol zone of a Linux reply, in device pixels: its symbols' boxes, a pixel larger all round. */
export function symbolZones(reply, scale) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.symbol && n.frame) {
      const [x, y, w, h] = n.frame.map((v) => v * scale);
      out.push([Math.floor(x) - 1, Math.floor(y) - 1, Math.ceil(w) + 3, Math.ceil(h) + 3]);
    }
    for (const c of n.children ?? []) walk(c);
  };
  walk(reply.inspect?.views ?? reply.inspect);
  return out;
}

/**
 * The text band of a Linux reply, in device pixels: the box of every text it draws (its inspect
 * children of class `text`), grown by `band` pixels all round. The oracle's texts sit in the same
 * boxes (text bounds within 0.1 device pixel of the oracle's); where CoreText and FreeType set the
 * same glyph at the same place they still antialias it differently, and the band is where that is
 * tolerated. Not an accessibility element's bounds: an element can be a whole tile.
 */
export function textZones(reply, scale, band) {
  const out = [];
  const walk = (n, ox, oy) => {
    if (!n || typeof n !== 'object') return;
    const [x, y, w, h] = n.frame ?? [0, 0, 0, 0];
    if (n.class === 'text') {
      out.push([Math.floor((ox + x) * scale) - band, Math.floor((oy + y) * scale) - band,
        Math.ceil(w * scale) + 2 * band + 1, Math.ceil(h * scale) + 2 * band + 1]);
    }
    for (const c of n.children ?? []) walk(c, ox + x, oy + y);
  };
  walk(reply.inspect?.views ?? reply.inspect, 0, 0);
  return out;
}

/** RGB pixels as a PNG. */
function encodePng(width, height, rgb) {
  const chunk = (kind, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(kind, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Oracle | Linux | difference (red over the oracle, faded), side by side, 16 px apart. */
function sideBySide(a, b) {
  const gap = 16, w = a.width + b.width + Math.min(a.width, b.width) + 2 * gap, h = Math.max(a.height, b.height);
  const rgb = Buffer.alloc(w * h * 3, 0xc8);
  const put = (img, ox) => {
    for (let y = 0; y < img.height; y++) img.rgb.copy(rgb, (y * w + ox) * 3, y * img.width * 3, (y + 1) * img.width * 3);
  };
  put(a, 0);
  put(b, a.width + gap);
  const ox = a.width + b.width + 2 * gap;
  for (let y = 0; y < Math.min(a.height, b.height); y++) {
    for (let x = 0; x < Math.min(a.width, b.width); x++) {
      const i = (y * a.width + x) * 3, j = (y * b.width + x) * 3, k = (y * w + ox + x) * 3;
      const differ = [0, 1, 2].some((c) => Math.abs(a.rgb[i + c] - b.rgb[j + c]) > 32);
      if (differ) { rgb[k] = 230; rgb[k + 1] = 30; rgb[k + 2] = 30; }
      else for (let c = 0; c < 3; c++) rgb[k + c] = 255 - ((255 - a.rgb[i + c]) >> 2);
    }
  }
  return encodePng(w, h, rgb);
}

const png = (m) => (m.png ? decodePng(Buffer.from(m.png, 'base64')) : null);

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (v, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;

/** One matched frame: how far the Linux answer is from the oracle's. */
export function compare(o, l, diffName) {
  const box = (m) => (m.at ? m.at : [0, 0, m.width, m.height]);
  const [ob, lb] = [box(o), box(l)];
  const oNodes = (o.semantics?.nodes ?? []).filter((n) => n.text);
  const lNodes = (l.semantics?.nodes ?? []).filter((n) => n.text);
  // Text nodes paired in order, each oracle node with the next Linux node of the same text.
  const pairs = [];
  let from = 0;
  const missing = [];
  for (const n of oNodes) {
    const i = lNodes.findIndex((m, j) => j >= from && m.text === n.text);
    if (i < 0) { missing.push(n.text); continue; }
    pairs.push([n, lNodes[i]]);
    from = i + 1;
  }
  const paired = new Set(pairs.map(([, m]) => m));
  const extra = lNodes.filter((m) => !paired.has(m)).map((m) => m.text);
  const dBounds = pairs.map(([a, b]) => mean(a.bounds.map((v, k) => Math.abs(v - b.bounds[k]))));
  const dY = pairs.map(([a, b]) => Math.abs(a.bounds[1] - b.bounds[1]));
  return {
    dHeight: Math.abs(ob[3] - lb[3]),
    dWidth: Math.abs(ob[2] - lb[2]),
    dPlaceY: o.at && l.at ? Math.abs(o.at[1] - l.at[1]) : 0,
    texts: oNodes.length,
    matched: pairs.length,
    missing,
    extra,
    dBounds: mean(dBounds),
    // The largest difference of any matched node's bounds (x, y, width or height): layout's stage.
    maxBoundsPx: Math.max(0, ...pairs.flatMap(([a, b]) => a.bounds.map((v, k) => Math.abs(v - b.bounds[k])))),
    dY: mean(dY),
    ...(() => {
      const [a, b] = [png(o), png(l)];
      if (diffName && a && b) writeFileSync(diffName, sideBySide(a, b));
      const symbols = symbolZones(l, l.density ?? 3);
      return {
        pixels: pixelDiff(a, b, symbols),
        pixelsOutsideText: pixelDiff(a, b, [...symbols, ...textZones(l, l.density ?? 3, textBand)]),
      };
    })(),
    roles: pairs.filter(([a, b]) => (a.role ?? null) !== (b.role ?? null) || !!a.clickable !== !!b.clickable).length,
  };
}

// What compare() reads of an answer: two answers alike in these score alike.
const stable = (r) => JSON.stringify([r.png, r.semantics, r.inspect, r.at, r.width, r.height, r.density]);
if (isMain) main();
function main() {
const self = readFileSync(fileURLToPath(import.meta.url));
let cache = null;
const fresh = new Map();
if (cachePath) {
  try { cache = new Map(Object.entries(JSON.parse(readFileSync(cachePath, 'utf8')))); } catch { cache = new Map(); }
}
const oracle = frames(oraclePath);
const linux = frames(linuxPath);
const rows = [];
if (diffsDir) mkdirSync(diffsDir, { recursive: true });
for (const [key, o] of oracle) {
  const l = linux.get(key);
  if (!l) continue;
  const name = diffsDir
    ? `${diffsDir}/${String(rows.length + 1).padStart(2, '0')}-${o.target.split('.').pop()}${o.screen ? `-in-${o.screen.split('#')[1]}` : ''}.png`
    : null;
  const id = cache && createHash('sha1').update(self).update(String(textBand))
    .update(stable(o.reply)).update('\0').update(stable(l.reply)).digest('hex');
  let score = id && cache.get(id);
  if (!score || (name && !existsSync(name))) score = compare(o.reply, l.reply, name);
  if (id) fresh.set(id, score);
  // Knobs the oracle did not apply (oracle/knobs.json): the frame is not the oracle's for them.
  const unapplied = o.reply.unappliedKnobs?.length ? { unappliedKnobs: o.reply.unappliedKnobs } : {};
  rows.push({ key, target: o.target, screen: o.screen, ...(name ? { diff: name } : {}), ...unapplied, ...score });
}
// The cache keeps this run's frames only: it cannot grow past one recording.
if (cachePath) writeFileSync(cachePath, JSON.stringify(Object.fromEntries(fresh)));
const onlyOracle = [...oracle.keys()].filter((k) => !linux.has(k));
const onlyLinux = [...linux.keys()].filter((k) => !oracle.has(k));

const texts = rows.reduce((a, r) => a + r.texts, 0);
const matched = rows.reduce((a, r) => a + r.matched, 0);
const summary = {
  frames: rows.length,
  oracleOnly: onlyOracle.length,
  linuxOnly: onlyLinux.length,
  textAgreement: texts ? round((matched / texts) * 100) : 100,
  meanBoundsPx: round(mean(rows.filter((r) => r.matched).map((r) => r.dBounds))),
  meanTextYPx: round(mean(rows.filter((r) => r.matched).map((r) => r.dY))),
  meanHeightPx: round(mean(rows.map((r) => r.dHeight))),
  meanPlaceYPx: round(mean(rows.filter((r) => r.screen).map((r) => r.dPlaceY))),
  roleMismatches: rows.reduce((a, r) => a + r.roles, 0),
  meanPixelsDifferingPct: round(mean(rows.filter((r) => r.pixels != null).map((r) => r.pixels))),
  meanPixelsOutsideTextPct: round(mean(rows.filter((r) => r.pixelsOutsideText != null).map((r) => r.pixelsOutsideText)), 3),
  maxPixelsOutsideTextPct: round(Math.max(0, ...rows.filter((r) => r.pixelsOutsideText != null).map((r) => r.pixelsOutsideText)), 3),
  pixelTolerancePct,
  framesPixelPerfect: rows.filter((r) => r.pixelsOutsideText != null && r.pixelsOutsideText <= pixelTolerancePct).length,
  framesWithPixels: rows.filter((r) => r.pixelsOutsideText != null).length,
};

if (asJson) {
  console.log(JSON.stringify({ summary, frames: rows, oracleOnly: onlyOracle, linuxOnly: onlyLinux }, null, 2));
} else {
  for (const r of rows) {
    const where = r.screen ? ` in ${r.screen.split('#')[1]}` : '';
    const text = r.missing.length || r.extra.length
      ? `  missing ${JSON.stringify(r.missing)} extra ${JSON.stringify(r.extra)}` : '';
    console.log(`${r.target}${where}: Δh ${r.dHeight} · Δplace ${r.dPlaceY} · text ${r.matched}/${r.texts} · Δbounds ${round(r.dBounds)} · Δy ${round(r.dY)} · roles ${r.roles}${r.pixels != null ? ` · pixels ${round(r.pixels)}%` : ''}${r.pixelsOutsideText != null ? ` (outside text ${round(r.pixelsOutsideText, 3)}%)` : ''}${text}`);
  }
  console.log(`\n${summary.frames} frame(s) compared (${summary.oracleOnly} only in the oracle, ${summary.linuxOnly} only on Linux)`);
  console.log(`text agreement ${summary.textAgreement}% · mean |Δ| bounds ${summary.meanBoundsPx} px, text y ${summary.meanTextYPx} px, height ${summary.meanHeightPx} px, place y ${summary.meanPlaceYPx} px · role mismatches ${summary.roleMismatches} · pixels differing ${summary.meanPixelsDifferingPct}%, outside the text band (${textBand} px) ${summary.meanPixelsOutsideTextPct}% (worst frame ${summary.maxPixelsOutsideTextPct}%)`);
  console.log(`pixel-perfect within tolerance (≤ ${pixelTolerancePct}% outside the text band): ${summary.framesPixelPerfect}/${summary.framesWithPixels} frames`);
}
// exitCode, not exit(): a piped stdout is written asynchronously, and exit() would cut a long --json short.
process.exitCode = rows.length ? 0 : 2;
}
