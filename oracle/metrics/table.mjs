#!/usr/bin/env node
// What measure.sh measured → the table the engine sets its open font to (OPENSWIFTUI_FONT_METRICS), for apps only: the
// oracle's cases are drawn in the open font on both sides, and take no table.
//
//   node table.mjs <measured folder> <table.json>
//
// A character's advance over the size of its font is, up to 17 points, a number of its own plus one for the size
// (`tracking`); from 28 up the same with other numbers; between the two it is measured at each of `sizes` and
// interpolated. All in ten-thousandths of the size. Prints how far the table is from every measure it comes from.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, out] = process.argv.slice(2);
if (!out) { console.error('usage: table.mjs <measured folder> <table.json>'); process.exit(2); }
const m = JSON.parse(readFileSync(join(folder, 'text.json'), 'utf8'));
const weights = { ultraLight: -0.8, thin: -0.6, light: -0.4, regular: 0, medium: 0.23, semibold: 0.3, bold: 0.4, heavy: 0.56, black: 0.62 };
const em = (v, size) => Math.round((v / size) * 10000);
const H = m.characters.indexOf('H');
const between = [17, 18, 20, 22, 24, 26, 28];

const faces = [];
for (const design of ['default', 'rounded', 'monospaced', 'serif']) for (const [name, weight] of Object.entries(weights)) for (const italic of [false, true]) {
  const all = m.fonts.filter((f) => f.design === design && f.weight === name && f.italic === italic);
  if (!all.length) continue;
  const sizes = design === 'default' && !italic ? between : [17, 20, 28];
  const at = (size) => all.find((f) => f.size === size);
  const face = { design, weight, italic, sizes, advances: sizes.map((s) => at(s).advances.map((v) => em(v, s))) };
  // Where a size has a tracking of its own, from the capital H.
  face.tracking = all.filter((f) => f.size < 17).map((f) => [f.size, em(f.advances[H], f.size) - face.advances[0][H]])
    .concat([[17, 0]]);
  face.display = [[28, 0]].concat(all.filter((f) => f.size > 28).map((f) => [f.size, em(f.advances[H], f.size) - face.advances.at(-1)[H]]));
  const digits = (size) => m.digits.find((d) => d.weight === name && d.size === size);
  if (design === 'default' && !italic) face.digit = [em(digits(17).advances[0], 17), em(digits(28).advances[0], 28)];
  faces.push(face);
}
const kerns = m.pairs.map((p) => ({ weight: weights[p.weight], size: p.size, pairs: Object.fromEntries(Object.entries(p.kerns).map(([k, v]) => [k, em(v, p.size)])) }));
const line = m.fonts.find((f) => f.design === 'default' && f.weight === 'regular' && f.size === 40).lines;
const styles = Object.fromEntries(Object.entries(m.styles).map(([style, sizes]) => [style, Object.fromEntries(Object.entries(sizes).map(([c, l]) => [c, [l.size, l.leading]]))]));
const table = {
  about: 'What iOS 18.5 answers for the widths and lines of its system font (motu oracle/metrics, public calls), in ten-thousandths of the size. No outline, no font file.',
  characters: m.characters.join(''),
  ascent: line.ascender / 40, descent: -line.descender / 40, capHeight: line.capHeight / 40,
  faces, kerns, styles,
};
writeFileSync(out, JSON.stringify(table).replace(/\},\{"design"/g, '},\n{"design"') + '\n');

const lerp = (points, x) => {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (x <= points[i][0]) { const [a, b] = [points[i - 1], points[i]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
  return points.at(-1)[1];
};
let worst = 0, what = '';
for (const f of m.fonts) {
  const face = faces.find((x) => x.design === f.design && x.weight === weights[f.weight] && x.italic === f.italic);
  f.advances.forEach((v, i) => {
    if (v === 0) return;
    const now = f.size <= 17 ? face.advances[0][i] + lerp(face.tracking, f.size) : f.size >= 28 ? face.advances.at(-1)[i] + lerp(face.display, f.size)
      : lerp(face.sizes.map((s, k) => [s, face.advances[k][i]]), f.size);
    const off = Math.abs(now / 10000 * f.size - v);
    if (off > worst) { worst = off; what = `${JSON.stringify(m.characters[i])} ${f.design} ${f.weight} ${f.size}${f.italic ? ' italic' : ''}`; }
  });
}
console.log(`${faces.length} faces, ${m.characters.length} characters; the furthest from its measure: ${worst.toFixed(3)} points (${what})`);
