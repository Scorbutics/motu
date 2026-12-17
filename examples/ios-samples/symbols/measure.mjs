// node measure.mjs <ios-lab-recording.jsonl> <font.ttf> → metrics.json: each SF Symbol's metrics as the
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
// Positions are on the oracle's 3× pixel grid: a third of a point is the measure's precision.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [recording, fontPath] = process.argv.slice(2);
if (!recording || !fontPath) {
  console.error('usage: measure.mjs <ios-lab-recording.jsonl> <font.ttf>');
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

const reply = readFileSync(recording, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  .filter((l) => l.request?.target === 'LabProbes.SymbolProbe')
  .flatMap((l) => l.replies ?? []).find((r) => r.inspect?.views);
if (!reply) {
  console.error(`measure: ${recording} has no settled LabProbes.SymbolProbe`);
  process.exit(2);
}
const layers = reply.inspect.views.children;
const images = reply.semantics.nodes.filter((n) => n.role === 'image');
const third = (v) => Math.round(v * 3) / 3;
const r2 = (v) => Math.round(v * 100) / 100;

const symbols = {};
const labels = {};
cases.forEach((c, i) => {
  const [marker, box, glyph, labelBox, , , title] = layers.slice(i * 11, i * 11 + 11).map((l) => l.frame);
  const [pointSize, styleWeight] = styles[c.style];
  const baseline = third(marker[1] + marker[3] - box[1]);
  const capHeight = r2(2 * (labelBox[1] + baseline - (title[1] + font.lineCentre(pointSize))));
  (symbols[c.name] ??= []).push({
    pointSize,
    weight: weights[c.weight ?? styleWeight],
    scale: c.scale,
    width: r2(box[2]),
    height: r2(box[3]),
    baseline: r2(baseline),
    capHeight,
    drawn: [glyph[0] - box[0], glyph[1] - box[1], glyph[2], glyph[3]].map(r2),
  });
  // Two image elements a row: the HStack's and the VStack's (the Label is one element, its title).
  labels[c.name] = images[i * 2]?.text;
});
writeFileSync(join(here, 'metrics.json'), JSON.stringify({
  about: `Measured by measure.mjs from the iOS oracle's LabProbes.SymbolProbe (${recording.split('/').slice(-2).join('/')}).`,
  symbols,
  labels,
}, null, 1) + '\n');
console.error(`measure: ${cases.length} cases → metrics.json`);
