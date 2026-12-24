#!/usr/bin/env node
// Real apps' screens, iOS beside Linux: where each thing both read aloud is, and its size, in points.
//
//   node compare.mjs <linux dir> <recorded dir>
//     <linux dir>      what `../launch.mjs shoot` wrote: 0.json, 1.json … (pixels, 3 to the point)
//     <recorded dir>   what record.sh wrote: screens/0.json, 1.json … (XCTest's tree, points)
//
// Things are paired by what they say, in reading order. A width is compared for what is not a lone text: the two
// sides draw text in different fonts (SF Pro there, Inter here). Prints each screen's pairs further apart than
// 1.5 points and what only one side has. It measures; what a difference means is for whoever reads it.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [linuxDir, recorded] = process.argv.slice(2);
if (!recorded) { console.error('usage: compare.mjs <linux dir> <recorded dir>'); process.exit(2); }
const plain = (t) => String(t ?? '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[\u200e\u200f]/g, '').trim();
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
// XCUIElement.ElementType: the ones a person reads or touches.
const kinds = { 9: 'button', 43: 'image', 48: 'text', 49: 'field', 50: 'field', 40: 'switch', 52: 'text view', 45: 'search field', 39: 'link' };
const onScreen = ([x, y, w, h]) => w > 0 && h > 0 && x < 402 && y < 874 && x + w > 0 && y + h > 0;

function ios(node, inside = false, found = []) {
  const kind = kinds[node.type];
  if (kind && (node.label || node.value) && onScreen(node.frame) && !(inside && kind !== 'button')) found.push({ text: plain(node.label || node.value), kind, at: node.frame });
  for (const c of node.children ?? []) ios(c, inside || kind === 'button', found);
  return found;
}
const linux = (nodes) => nodes.map((n) => ({ text: plain(n.text), kind: n.role ?? 'text', at: n.bounds.map((v) => v / 3) })).filter((n) => n.text && onScreen(n.at));

let paired = 0, close = 0, screens = 0;
for (let n = 0; existsSync(join(recorded, `screens/${n}.json`)); n++) {
  const theirs = read(join(recorded, `screens/${n}.json`)), file = join(linuxDir, `${n}.json`);
  console.log(`\n${n} ${theirs.name}${theirs.tapped ? '' : ' (iOS: nothing to tap)'}`);
  if (!existsSync(file) || !theirs.tree) { console.log('  only one side has it'); continue; }
  screens++;
  const a = ios(theirs.tree), b = linux(read(file)), taken = new Set();
  const only = [];
  for (const x of a) {
    // Of several that say the same, the nearest: the two sides may read them in another order.
    const far = (y) => Math.hypot(y.at[0] + y.at[2] / 2 - x.at[0] - x.at[2] / 2, y.at[1] + y.at[3] / 2 - x.at[1] - x.at[3] / 2);
    const j = b.reduce((best, y, i) => (!taken.has(i) && y.text === x.text && (best < 0 || far(y) < far(b[best])) ? i : best), -1);
    if (j < 0) { only.push(x); continue; }
    taken.add(j); paired++;
    const y = b[j], d = x.at.map((v, i) => y.at[i] - v), text = x.kind === 'text';
    // A text is compared by its middle's height (the fonts' line heights differ), and by the edge nearest its side.
    const off = { x: text ? [d[0], d[0] + d[2] / 2, d[0] + d[2]].sort((p, q) => Math.abs(p) - Math.abs(q))[0] : d[0], y: d[1] + d[3] / 2, h: d[3], ...(text ? {} : { w: d[2] }) };
    if (Object.values(off).every((v) => Math.abs(v) <= 1.5)) close++;
    else console.log(`  ${x.kind} "${x.text.slice(0, 50)}" iOS [${x.at.map((v) => v.toFixed(1)).join(' ')}] Linux ${Object.entries(off).filter(([, v]) => Math.abs(v) > 1.5).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v.toFixed(1)}`).join(', ')}`);
  }
  for (const [side, list] of [['iOS', only], ['Linux', b.filter((_, i) => !taken.has(i))]]) if (list.length) console.log(`  only ${side}: ${list.map((x) => `${x.kind} "${x.text.slice(0, 40)}"`).join(' | ')}`);
}
console.log(`\n${screens} screen(s), ${paired} pair(s), ${close} within 1.5 points`);
process.exit(paired ? 0 : 2);
