// node measure.mjs <ios-lab-recording.jsonl>… <font.ttf> → metrics.json: each SF Symbol's metrics as the
// iOS oracle lays it out, read from the lab probe LabProbes.SymbolProbe (../LabProbes/Sources).
//
// The probe draws each case (symbol, font, scale) in a row: a 3×3 marker and the symbol in a
// first-text-baseline HStack, the symbol as a Label's icon beside "Hg", and the symbol over "Hg" in a
// VStack, each image and text over a colour fill. The oracle's view tree gives, per row, 11 layers in
// that order: marker · box, glyph · box, glyph, title fill, title · box, glyph, title fill, title.
//   box       the symbol's fill: the size layout gives it
//   drawn     its glyph (ColorShapeLayer) in the box
//   baseline  the marker's bottom, from the box's top
//   capHeight what centres it on the Label's first text line (the title-and-icon style aligns
//             `_firstTextLineCenter`: baseline − capHeight/2): from the title's line centre, which
//             the lab's font gives (the oracle draws text in it too: <font.ttf>, Inter)
//   label     how the oracle reads the symbol (its image element)
// Positions are on the oracle's 3× pixel grid, each edge snapped on its own: one box reads a third of a
// point more or less by where it lands (a row's play.fill boxes: 17.33 and 17.67 tall). Every instance
// is measured (the row's three boxes, in each recording given: a capture with other rows lands them at
// other phases) and the mean kept, which approaches the size before snapping.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const fontPath = args.pop();
const recordings = args;
if (!recordings.length || !fontPath) {
  console.error('usage: measure.mjs <ios-lab-recording.jsonl>… <font.ttf>');
  process.exit(2);
}

// The probe's cases, from its source: name, text style, weight, scale.
const probe = readFileSync(join(here, '..', 'LabProbes', 'Sources', 'SymbolProbe.swift'), 'utf8');
const cases = [...probe.matchAll(/Case\(name: "([^"]+)", font: \.(\w+)(?:\.weight\(\.(\w+)\))?, scale: \.(\w+)\)/g)]
  .map(([, name, style, weight, scale]) => ({ name, style, weight, scale }));
// iOS text styles at the default content size (Apple's Human Interface Guidelines: Typography).
const styles = { largeTitle: [34, 'regular'], title: [28, 'regular'], title2: [22, 'regular'], title3: [20, 'regular'],
  headline: [17, 'semibold'], body: [17, 'regular'], callout: [16, 'regular'], subheadline: [15, 'regular'],
  footnote: [13, 'regular'], caption: [12, 'regular'], caption2: [11, 'regular'] };
// Font.Weight's values.
const weights = { ultraLight: -0.8, thin: -0.6, light: -0.4, regular: 0, medium: 0.23, semibold: 0.3, bold: 0.4, heavy: 0.56, black: 0.62 };

// The lab font's vertical metrics (head, hhea, OS/2): where a line's centre is, per point size.
function fontMetrics(path) {
  const f = readFileSync(path);
  const tables = {};
  for (let i = 0, n = f.readUInt16BE(4); i < n; i++) {
    const r = 12 + i * 16;
    tables[f.toString('latin1', r, r + 4)] = f.readUInt32BE(r + 8);
  }
  const upm = f.readUInt16BE(tables.head + 18);
  const ascender = f.readInt16BE(tables.hhea + 4);
  const capHeight = f.readInt16BE(tables['OS/2'] + 88);
  return { lineCentre: (size) => ((ascender - capHeight / 2) / upm) * size };
}
const font = fontMetrics(fontPath);

const third = (v) => Math.round(v * 3) / 3;
const r2 = (v) => Math.round(v * 100) / 100;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Per case, every observation: [width, height, baseline, capHeight, drawn x, y, w, h].
const seen = cases.map(() => []);
const labels = {};
for (const recording of recordings) {
  const reply = readFileSync(recording, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    .filter((l) => l.request?.target === 'LabProbes.SymbolProbe')
    .flatMap((l) => l.replies ?? []).find((r) => r.inspect?.views);
  if (!reply) {
    console.error(`measure: ${recording} has no settled LabProbes.SymbolProbe`);
    process.exit(2);
  }
  const layers = reply.inspect.views.children;
  const images = reply.semantics.nodes.filter((n) => n.role === 'image');
  // The probe's rows as that capture's source had them: its cases are the current ones' first rows.
  const rows = Math.floor(layers.length / 11);
  cases.slice(0, rows).forEach((c, i) => {
    const [marker, box, glyph, box2, glyph2, , title, box3, glyph3] =
      layers.slice(i * 11, i * 11 + 11).map((l) => l.frame);
    const [pointSize] = styles[c.style];
    const baseline = third(marker[1] + marker[3] - box[1]);
    const capHeight = 2 * (box2[1] + baseline - (title[1] + font.lineCentre(pointSize)));
    for (const [b, g, first] of [[box, glyph, true], [box2, glyph2], [box3, glyph3]]) {
      seen[i].push([b[2], b[3], first ? baseline : null, first ? capHeight : null, g[0] - b[0], g[1] - b[1], g[2], g[3]]);
    }
    // Two image elements a row: the HStack's and the VStack's (the Label is one element, its title).
    labels[c.name] = images[i * 2]?.text;
  });
}

const symbols = {};
cases.forEach((c, i) => {
  if (!seen[i].length) return;
  const at = (k) => r2(mean(seen[i].map((o) => o[k]).filter((v) => v != null)));
  const [, styleWeight] = styles[c.style];
  (symbols[c.name] ??= []).push({
    pointSize: styles[c.style][0],
    weight: weights[c.weight ?? styleWeight],
    scale: c.scale,
    width: at(0),
    height: at(1),
    baseline: at(2),
    capHeight: at(3),
    drawn: [at(4), at(5), at(6), at(7)],
  });
});
writeFileSync(join(here, 'metrics.json'), JSON.stringify({
  about: `Measured by measure.mjs from the iOS oracle's LabProbes.SymbolProbe (${recordings.map((r) => r.split('/').slice(-3).join('/')).join(', ')}).`,
  symbols,
  labels,
}, null, 1) + '\n');
console.error(`measure: ${Object.keys(symbols).length} cases, ${recordings.length} recordings → metrics.json`);
