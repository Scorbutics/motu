#!/usr/bin/env node
// Sets the display list SwiftUI printed for each oracle frame (SWIFTUI_PRINT_TREE, the reply's
// `printTree`) beside the one OpenSwiftUI printed for the same frame on Linux (OPENSWIFTUI_PRINT_TREE).
// The pixels say THAT a frame differs; the two display lists say WHERE it starts: an item one side
// lacks, a frame laid out elsewhere, a path drawn with other points.
//
//   node tree-compare.mjs <oracle.jsonl> <linux.jsonl> [--json] [--all]
//
// Frames are paired as compare.mjs pairs them (recording.mjs). Each prints its display list as an
// indented S-expression, one node a line: `(item #:identity 87 #:version 2271`, `(frame (37.0 8.0;
// 328.0 160.0))`, `(shape`, `(path 160 80 m …)`. SwiftUI prints one per update; the last one printed
// for the frame is the one it settled on. A frame SwiftUI did not redraw printed none: not compared.
//
// Before comparing, what is not the display list is left out: the header (an address, a time), the
// counters (`#:identity`, `#:version`, `content-seed`: they count every view the process made), and
// the module of a type (`SwiftUI.` / `OpenSwiftUI.`). Then per frame:
//   same       the same lines, every number within 0.001 (SwiftUI prints 2.02906e-15 for a 0);
//   geometry   the same lines but for numbers: the largest difference, and the line it is in;
//   structure  other lines: the first line where they part, and the kinds of node one side has more of.
// FLAGS — `#:required true` on an item, `#:platform-group` on an effect — are counted apart, by name and
// per side, so that one side lacking a flag everywhere does not hide where the lists part.
// Exits 0 when it compared a frame, 2 when it could not (nothing paired, or no trees recorded).
import { frames } from './recording.mjs';

const argv = process.argv.slice(2);
const [oraclePath, linuxPath] = argv.filter((a) => !a.startsWith('--'));
const asJson = argv.includes('--json');
const showAll = argv.includes('--all');
if (!oraclePath || !linuxPath) {
  console.error('usage: tree-compare.mjs <oracle.jsonl> <linux.jsonl> [--json] [--all]');
  process.exit(2);
}

/** Numbers this close are the same number. */
const epsilon = 0.001;
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

/** The last display list printed, as its normalized lines (and `flags`: how many nodes carry each);
 * null when none was printed. */
function lastTree(printed) {
  if (typeof printed !== 'string') return null;
  const at = printed.lastIndexOf('(display-list');
  if (at < 0) return null;
  const lines = [];
  const flags = {};
  for (const raw of printed.slice(at).split('\n')) {
    if (!raw.trim()) continue;
    if (lines.length && !/^\s/.test(raw)) break; // the next header, or another print
    const line = raw
      .replace(/ ?#:([\w-]+)(?: true)?(?= *$| +#:)/g, (_, name) => { flags[name] = (flags[name] ?? 0) + 1; return ''; })
      .replace(/ ?#:identity \d+/g, '')
      .replace(/ ?#:version \d+/g, '')
      .replace(/\b(?:Open)?SwiftUI(?:Core)?\./g, '')
      .trimEnd();
    const seed = line.match(/^\s*\(content-seed \d+\)(\)*)$/);
    if (seed) {
      // The parentheses it closed for its parents stay.
      if (seed[1] && lines.length) lines[lines.length - 1] += seed[1];
      continue;
    }
    lines.push(line);
  }
  lines.flags = flags;
  return lines;
}

/** A line as its shape (numbers replaced) and its numbers. */
const split = (line) => ({ shape: line.replace(NUMBER, '#'), numbers: (line.match(NUMBER) ?? []).map(Number) });
const head = (line) => (line.trim().match(/^\(([\w-]+)/) ?? [, line.trim().slice(0, 24)])[1];

function compareTrees(o, l) {
  const [a, b] = [o.map(split), l.map(split)];
  const sameShape = a.length === b.length && a.every((x, i) => x.shape === b[i].shape);
  if (sameShape) {
    let worst = 0;
    let where = null;
    a.forEach((x, i) => x.numbers.forEach((v, k) => {
      const d = Math.abs(v - b[i].numbers[k]);
      if (d > worst) { worst = d; where = i; }
    }));
    if (worst <= epsilon) return { verdict: 'same', lines: a.length };
    return {
      verdict: 'geometry',
      lines: a.length,
      maxDelta: Number(worst.toPrecision(4)),
      oracle: o[where].trim().slice(0, 160),
      linux: l[where].trim().slice(0, 160),
    };
  }
  const first = a.findIndex((x, i) => !b[i] || x.shape !== b[i].shape);
  const at = first < 0 ? a.length : first;
  const count = (lines) => lines.reduce((m, x) => m.set(head(x), (m.get(head(x)) ?? 0) + 1), new Map());
  const [ca, cb] = [count(o), count(l)];
  const kinds = {};
  for (const k of new Set([...ca.keys(), ...cb.keys()])) {
    const d = (cb.get(k) ?? 0) - (ca.get(k) ?? 0);
    if (d) kinds[k] = d;
  }
  return {
    verdict: 'structure',
    lines: a.length,
    linuxLines: b.length,
    line: at + 1,
    oracle: (o[at] ?? '(end)').trim().slice(0, 160),
    linux: (l[at] ?? '(end)').trim().slice(0, 160),
    kinds, // per kind of node: how many more Linux has (negative: fewer)
  };
}

const oracle = frames(oraclePath);
const linux = frames(linuxPath);
const rows = [];
let paired = 0;
let notRedrawn = 0;
let noLinuxTree = 0;
for (const [key, o] of oracle) {
  const l = linux.get(key);
  if (!l) continue;
  paired++;
  const ot = lastTree(o.reply.printTree);
  if (!ot) { notRedrawn++; continue; }
  const lt = lastTree(l.reply.printTree);
  if (!lt) { noLinuxTree++; continue; }
  rows.push({ key, target: o.target, screen: o.screen, ...compareTrees(ot, lt), flags: [ot.flags, lt.flags] });
}
const by = (v) => rows.filter((r) => r.verdict === v).length;
const kinds = {};
for (const r of rows) for (const [k, d] of Object.entries(r.kinds ?? {})) kinds[k] = (kinds[k] ?? 0) + d;
const summary = {
  paired,
  compared: rows.length,
  same: by('same'),
  geometry: by('geometry'),
  structure: by('structure'),
  notRedrawnByOracle: notRedrawn,
  noLinuxTree,
  kinds,
  // Per flag: how many nodes carry it, in the oracle's lists and in Linux's.
  flags: rows.reduce((m, r) => {
    r.flags.forEach((side, i) => { for (const [k, n] of Object.entries(side)) (m[k] ??= [0, 0])[i] += n; });
    return m;
  }, {}),
};

if (asJson) {
  console.log(JSON.stringify({ summary, frames: rows }, null, 2));
} else {
  for (const r of rows) {
    if (r.verdict === 'same' && !showAll) continue;
    const where = r.screen ? ` in ${r.screen.split('#')[1]}` : '';
    if (r.verdict === 'same') console.log(`${r.target}${where}: same (${r.lines} lines)`);
    else if (r.verdict === 'geometry') console.log(`${r.target}${where}: geometry, up to ${r.maxDelta}\n    oracle ${r.oracle}\n    linux  ${r.linux}`);
    else console.log(`${r.target}${where}: structure from line ${r.line} (${r.lines} lines, Linux ${r.linuxLines}) ${JSON.stringify(r.kinds)}\n    oracle ${r.oracle}\n    linux  ${r.linux}`);
  }
  console.log(`\n${summary.compared} display list(s) compared of ${paired} paired frame(s) (${notRedrawn} not redrawn by the oracle, ${noLinuxTree} without a Linux tree)`);
  console.log(`same ${summary.same} · geometry ${summary.geometry} · structure ${summary.structure}`);
  for (const [k, [a, b]] of Object.entries(summary.flags)) if (a !== b) console.log(`#:${k}: on ${a} node(s) in the oracle's lists, ${b} in Linux's`);
  if (Object.keys(kinds).length) console.log(`nodes Linux has more (+) or fewer (−) of, over all frames: ${Object.entries(kinds).map(([k, d]) => `${k} ${d > 0 ? '+' : ''}${d}`).join(' · ')}`);
}
process.exit(rows.length ? 0 : 2);
