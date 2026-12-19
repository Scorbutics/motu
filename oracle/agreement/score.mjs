#!/usr/bin/env node
// The agreement measure (oracle role): does Linux show an EDIT as iOS does?
//
//   node oracle/agreement/score.mjs [--oracle <capture-run>] [--local <dir>] [--json]
//   node oracle/agreement/score.mjs --oracle-recording <file> --local <dir>   (a self-test: Linux against itself agrees)
//
// The corpus is generate.mjs's: pairs of views, before and after one edit of the kinds real commits
// make. Both renderers recorded both sides (the capture: ios-oracle-ios-samples; Linux: the local
// loop's ios-engine-ios-samples, oracle/local.sh). Per pair, what the edit CHANGED, on each:
//   geometry  the texts it added and removed, how far each text that stayed moved or resized, and how
//             the frame's size changed (compare.mjs's pairing of text nodes, device pixels);
//   pixels    which pixels changed (by more than 32/255 in a channel), outside the symbol zone.
// The pair AGREES when the two changes are the same: the same texts added and removed, every move
// and the size change within the layout stage's 0.5 pt, and the changed-pixel masks overlapping by
// at least 90% (a changed pixel counts as shared when the other side changed one within a device
// pixel of it: CoreText and FreeType antialias one glyph differently). A pair that disagrees is a
// FALSE PASS waiting to happen: on Linux the edit looks like something it is not on iOS.
// Also the after-frames' own stages, by the dashboard's rules.
//
// The corpus is held out: this reports totals only (by edit kind at most), never a pair.
// Exits 0 with the numbers, 2 when it could not compute them (no pair recorded on both sides).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare, decodePng, symbolZones } from '../../swift/linux-renderer/compare.mjs';
import { frames } from '../../swift/linux-renderer/recording.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const argv = process.argv.slice(2);
const valueOf = (flag) => (argv.indexOf(flag) >= 0 ? argv[argv.indexOf(flag) + 1] : null);
const fail = (why) => { console.error(`agreement: ${why}`); process.exit(2); };
const oracleRun = valueOf('--oracle') ?? String(JSON.parse(readFileSync(join(root, 'oracle/bundle.json'), 'utf8')).run);
const runs = join(root, 'oracle/coverage/.runs');
const oraclePath = valueOf('--oracle-recording') ?? join(runs, oracleRun, 'ios-oracle-ios-samples', 'ios-lab-recording.jsonl');
const linuxPath = join(valueOf('--local') ?? join(runs, 'local'), 'ios-engine-ios-samples', 'linux-recording.jsonl');
for (const p of [oraclePath, linuxPath]) if (!existsSync(p)) fail(`no recording at ${p}`);
const kinds = JSON.parse(readFileSync(join(here, 'pairs.json'), 'utf8')).pairs;

// The dashboard's thresholds (dashboard.mjs): layout within 0.5 pt, pixels within 0.05%, at 3x.
const DENSITY = 3;
const LAYOUT_PX = 0.5 * DENSITY;
const PIXELS_PCT = 0.05;
const MASK_OVERLAP = 0.9;

/** The pairs both renderers recorded: id → {before, after} replies. */
function pairsOf(recording) {
  const out = new Map();
  for (const [key, f] of recording) {
    const m = String(key).match(/"name":"(Agreement\.\d+)\.(before|after)"/);
    if (!m || f.screen) continue;
    const pair = out.get(m[1]) ?? {};
    pair[m[2]] = f.reply;
    out.set(m[1], pair);
  }
  return out;
}

/** Text nodes paired in order, by text (compare.mjs's rule), keyed `text#occurrence` in the after-frame. */
function textDelta(before, after) {
  const texts = (r) => (r.semantics?.nodes ?? []).filter((n) => n.text);
  const [b, a] = [texts(before), texts(after)];
  const moved = new Map();
  const seen = new Map();
  const used = new Set();
  let from = 0;
  for (const n of a) {
    const occurrence = seen.get(n.text) ?? 0;
    seen.set(n.text, occurrence + 1);
    const i = b.findIndex((m, j) => j >= from && m.text === n.text);
    if (i < 0) continue;
    used.add(i);
    from = i + 1;
    moved.set(`${n.text}#${occurrence}`, n.bounds.map((v, k) => v - b[i].bounds[k]));
  }
  const added = a.filter((n) => ![...moved.keys()].some((k) => k.startsWith(`${n.text}#`))).map((n) => n.text);
  const removed = b.filter((_, i) => !used.has(i)).map((n) => n.text);
  const size = (r) => (r.at ? [r.at[2], r.at[3]] : [r.width, r.height]);
  const [sb, sa] = [size(before), size(after)];
  return { moved, added: added.sort(), removed: removed.sort(), size: [sa[0] - sb[0], sa[1] - sb[1]] };
}

function geometryAgrees(ios, linux) {
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  if (!same(ios.added, linux.added) || !same(ios.removed, linux.removed)) return false;
  if (ios.size.some((v, k) => Math.abs(v - linux.size[k]) > LAYOUT_PX)) return false;
  for (const [key, d] of ios.moved) {
    const e = linux.moved.get(key);
    if (!e || d.some((v, k) => Math.abs(v - e[k]) > LAYOUT_PX)) return false;
  }
  return linux.moved.size === ios.moved.size;
}

/** Which pixels an edit changed: a mask over both frames' extent (each laid over white), zones left out. */
function changed(before, after, zones) {
  const [b, a] = [before.png && decodePng(Buffer.from(before.png, 'base64')), after.png && decodePng(Buffer.from(after.png, 'base64'))];
  if (!b || !a) return null;
  const w = Math.max(a.width, b.width), h = Math.max(a.height, b.height);
  const at = (img, x, y, c) => (x < img.width && y < img.height ? img.rgb[(y * img.width + x) * 3 + c] : 255);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ([0, 1, 2].some((c) => Math.abs(at(a, x, y, c) - at(b, x, y, c)) > 32)) mask[y * w + x] = 1;
  }
  for (const [zx, zy, zw, zh] of zones) {
    for (let y = Math.max(0, zy); y < Math.min(h, zy + zh); y++) mask.fill(0, y * w + Math.max(0, zx), y * w + Math.max(0, Math.min(w, zx + zw)));
  }
  return { w, h, mask };
}

/** The share of changed pixels, on either side, that the other side changed within a device pixel. */
function overlap(p, q) {
  const near = (m, x, y) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < m.w && Y < m.h && m.mask[Y * m.w + X]) return true;
    }
    return false;
  };
  let total = 0, shared = 0;
  for (const [m, other] of [[p, q], [q, p]]) {
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (!m.mask[y * m.w + x]) continue;
      total++;
      if (near(other, x, y)) shared++;
    }
  }
  return total ? shared / total : 1;
}

const ios = pairsOf(frames(oraclePath));
const linux = pairsOf(frames(linuxPath));
const ids = Object.keys(kinds);
const rows = [];
for (const id of ids) {
  const o = ios.get(id), l = linux.get(id);
  if (!o?.before || !o?.after || !l?.before || !l?.after) { rows.push({ id, kind: kinds[id], recorded: false }); continue; }
  const geometry = geometryAgrees(textDelta(o.before, o.after), textDelta(l.before, l.after));
  const zones = [...symbolZones(l.before, l.before.density ?? DENSITY), ...symbolZones(l.after, l.after.density ?? DENSITY)];
  const [mo, ml] = [changed(o.before, o.after, zones), changed(l.before, l.after, zones)];
  const share = mo && ml ? overlap(mo, ml) : null;
  const pixels = share != null && share >= MASK_OVERLAP;
  const f = compare(o.after, l.after, null);
  const s2 = f.missing.length === 0 && f.extra.length === 0 && f.roles === 0;
  const s3 = s2 && f.maxBoundsPx <= LAYOUT_PX && f.dHeight <= LAYOUT_PX && f.dWidth <= LAYOUT_PX;
  const s4 = s3 && f.pixelsOutsideText != null && f.pixelsOutsideText <= PIXELS_PCT;
  rows.push({ id, kind: kinds[id], recorded: true, geometry, pixels, share, agrees: geometry && pixels, stages: [true, s2, s3, s4] });
}

const recorded = rows.filter((r) => r.recorded);
if (!recorded.length) fail(`no pair recorded on both sides (capture ${oracleRun}: ${ios.size} pair(s), Linux: ${linux.size})`);
const count = (f) => recorded.filter(f).length;
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const byVerb = {};
const byKind = {};
for (const r of recorded) {
  for (const [table, key] of [[byVerb, r.kind.split(' ')[0]], [byKind, r.kind]]) {
    table[key] ??= { pairs: 0, agree: 0 };
    table[key].pairs++;
    if (r.agrees) table[key].agree++;
  }
}
const summary = {
  capture: oracleRun,
  pairs: ids.length,
  recorded: recorded.length,
  agree: count((r) => r.agrees),
  geometryAgree: count((r) => r.geometry),
  pixelsAgree: count((r) => r.pixels),
  falsePassRatePct: pct(count((r) => !r.agrees), recorded.length),
  // Where the after-frame passes layout on Linux, the edit is trusted: how often it is shown wrong.
  trusted: count((r) => r.stages[2]),
  falsePassWhenTrustedPct: pct(count((r) => r.stages[2] && !r.agrees), count((r) => r.stages[2])),
  meanMaskOverlapPct: pct(recorded.filter((r) => r.share != null).reduce((a, r) => a + r.share, 0), recorded.filter((r) => r.share != null).length),
  afterStages: [0, 1, 2, 3].map((s) => count((r) => r.stages[s])),
  byVerb,
  // The kinds that disagree most: totals per kind, worst first.
  worstKinds: Object.entries(byKind).filter(([, v]) => v.agree < v.pairs)
    .sort((a, b) => (b[1].pairs - b[1].agree) - (a[1].pairs - a[1].agree)).slice(0, 8)
    .map(([kind, v]) => ({ kind, disagree: v.pairs - v.agree, pairs: v.pairs })),
};

if (argv.includes('--json')) console.log(JSON.stringify(summary, null, 2));
else {
  console.log(`agreement (capture ${oracleRun}): ${summary.recorded}/${summary.pairs} pairs recorded on both sides`);
  console.log(`  the edit shown alike: ${summary.agree}/${summary.recorded} (geometry ${summary.geometryAgree}, pixels ${summary.pixelsAgree}; mean mask overlap ${summary.meanMaskOverlapPct}%)`);
  console.log(`  false-pass rate ${summary.falsePassRatePct}% · where the after-frame passes layout (${summary.trusted}): ${summary.falsePassWhenTrustedPct}%`);
  console.log(`  after-frames by stage: ${summary.afterStages.join(' · ')}`);
  console.log(`  by verb: ${Object.entries(byVerb).map(([k, v]) => `${k} ${v.agree}/${v.pairs}`).join(' · ')}`);
  if (summary.worstKinds.length) console.log(`  disagreeing most: ${summary.worstKinds.map((k) => `${k.kind} ${k.disagree}/${k.pairs}`).join(' · ')}`);
}
