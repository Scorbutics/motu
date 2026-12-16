#!/usr/bin/env node
// Compares what the Linux engine answered with what the iOS oracle answered, frame by frame: the
// score the engine is improved against (step 3 of "motu for iOS without a Mac").
//
//   node compare.mjs <oracle.jsonl> <linux.jsonl> [--json]
//
// Both files are renderer recordings (MOTU_RECORD): `{conn, request, replies}` per line. A frame is
// matched to the oracle's by WHAT it shows, not by when it was asked: the island (target), its place
// in a screen (root and param), and its seed once every `keys` before it is applied. Slot names are
// random per page, so they cannot match.
//
// Per matched frame: the size (an island's own frame; in a screen, its place), where its place sits,
// and its text nodes: matched by text, in order; their bounds compared. Device pixels throughout.
// Exits 0 when it could compare (a score, good or bad), 2 when it could not (nothing matched).
import { readFileSync } from 'node:fs';

const [oraclePath, linuxPath] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const asJson = process.argv.includes('--json');
if (!oraclePath || !linuxPath) {
  console.error('usage: compare.mjs <oracle.jsonl> <linux.jsonl> [--json]');
  process.exit(2);
}

/** Canonical JSON: keys sorted, so two equal seeds have one text. */
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
  : JSON.stringify(v));

/** The settled frames of a recording, by what they show. The last answer for a key wins. */
function frames(path) {
  const slots = new Map(); // conn/slot → {target, seed, screen}
  const out = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const clean = line.replace(/\0/g, '').trim();
    if (!clean) continue;
    let r;
    try { r = JSON.parse(clean); } catch { continue; }
    const q = r.request ?? {};
    const id = `${r.conn}/${q.slot}`;
    if (q.type === 'mount') {
      slots.set(id, { target: q.target, seed: { ...(q.seed ?? {}) }, screen: q.screen ? `${q.screen.root}#${q.screen.param}` : '' });
    } else if (q.type === 'keys' && slots.has(id)) {
      Object.assign(slots.get(id).seed, q.values ?? {});
    } else {
      continue;
    }
    const slot = slots.get(id);
    const settled = (r.replies ?? []).find((m) => m.type === 'settled');
    if (!slot || !settled) continue;
    const key = `${slot.target} ${slot.screen ? `in ${slot.screen} ` : ''}${canon(slot.seed)}`;
    out.set(key, { target: slot.target, screen: slot.screen, reply: settled });
  }
  return out;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (v) => Math.round(v * 10) / 10;

/** One matched frame: how far the Linux answer is from the oracle's. */
function compare(o, l) {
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
    dY: mean(dY),
    roles: pairs.filter(([a, b]) => (a.role ?? null) !== (b.role ?? null) || !!a.clickable !== !!b.clickable).length,
  };
}

const oracle = frames(oraclePath);
const linux = frames(linuxPath);
const rows = [];
for (const [key, o] of oracle) {
  const l = linux.get(key);
  if (l) rows.push({ key, target: o.target, screen: o.screen, ...compare(o.reply, l.reply) });
}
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
};

if (asJson) {
  console.log(JSON.stringify({ summary, frames: rows, oracleOnly: onlyOracle, linuxOnly: onlyLinux }, null, 2));
} else {
  for (const r of rows) {
    const where = r.screen ? ` in ${r.screen.split('#')[1]}` : '';
    const text = r.missing.length || r.extra.length
      ? `  missing ${JSON.stringify(r.missing)} extra ${JSON.stringify(r.extra)}` : '';
    console.log(`${r.target}${where}: Δh ${r.dHeight} · Δplace ${r.dPlaceY} · text ${r.matched}/${r.texts} · Δbounds ${round(r.dBounds)} · Δy ${round(r.dY)} · roles ${r.roles}${text}`);
  }
  console.log(`\n${summary.frames} frame(s) compared (${summary.oracleOnly} only in the oracle, ${summary.linuxOnly} only on Linux)`);
  console.log(`text agreement ${summary.textAgreement}% · mean |Δ| bounds ${summary.meanBoundsPx} px, text y ${summary.meanTextYPx} px, height ${summary.meanHeightPx} px, place y ${summary.meanPlaceYPx} px · role mismatches ${summary.roleMismatches}`);
}
process.exit(rows.length ? 0 : 2);
