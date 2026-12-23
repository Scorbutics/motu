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
//
// node measure.mjs --sizes <ios-lab-recording.jsonl> adds to metrics.json the symbols it does not have, from
// LabProbes.SymbolSizeProbe (body, regular, medium scale: per symbol, a marker, its box, its glyph). Its cap
// height is not measured there: the star's, at the same font.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
if (args[0] === '--sizes') {
  addSizes(args[1]);
  process.exit(0);
}
const fontPath = args.pop();
const recordings = args;
if (!recordings.length || !fontPath) {
  console.error('usage: measure.mjs <ios-lab-recording.jsonl>… <font.ttf>');
  process.exit(2);
}

// The probe's cases, from its source: name, text style, weight, scale.
const probe = readFileSync(join(here, '..', 'LabProbes', 'Sources', 'SymbolProbe.swift'), 'utf8');
// A font is a text style (`.body`, `.headline.weight(.bold)`) or a size (`.system(size: 48)`).
const cases = [...probe.matchAll(/Case\(name: "([^"]+)", font: \.(?:system\(size: ([\d.]+)\)|(\w+))(?:\.weight\(\.(\w+)\))?, scale: \.(\w+)\)/g)]
  .map(([, name, size, style, weight, scale]) => ({ name, size: size && Number(size), style, weight, scale }));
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

const r2 = (v) => Math.round(v * 100) / 100;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Per case, every observation: boxes [width, height, drawn x, y, w, h], baselines (the marker's bottom
// from the box's top), and labels (the icon's top from its title's).
const seen = cases.map(() => ({ boxes: [], baselines: [], labels: [] }));
const labels = {};
const settled = (lines, target) => lines.filter((l) => l.request?.target === target)
  .flatMap((l) => l.replies ?? []).find((r) => r.inspect?.views);
const fills = { marker: '#ff4c4cff', box: '#99ccffff', title: '#ffe580ff' };

for (const recording of recordings) {
  const lines = readFileSync(recording, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const reply = settled(lines, 'LabProbes.SymbolProbe');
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
    for (const [b, g] of [[box, glyph], [box2, glyph2], [box3, glyph3]]) {
      seen[i].boxes.push([b[2], b[3], g[0] - b[0], g[1] - b[1], g[2], g[3]]);
    }
    seen[i].baselines.push(marker[1] + marker[3] - box[1]);
    seen[i].labels.push(box2[1] - title[1]);
    // Two image elements a row: the HStack's and the VStack's (the Label is one element, its title).
    labels[c.name] = images[i * 2]?.text;
  });

  // SymbolPhaseProbe, when the capture has it: per case, its baseline cells (marker · box, glyph) then
  // its Label cells (box, glyph · title fill, title), told apart by their fills.
  const phase = settled(lines, 'LabProbes.SymbolPhaseProbe');
  if (!phase) continue;
  let i = -1, inLabels = true, marker = null, box = null, titleFill = null;
  for (const layer of phase.inspect.views.children) {
    const f = layer.frame;
    if (layer.background === fills.marker) {
      if (inLabels) { i++; inLabels = false; }
      marker = f;
    } else if (layer.background === fills.box) {
      box = f;
      if (marker) { seen[i].baselines.push(marker[1] + marker[3] - f[1]); marker = null; }
    } else if (layer.background === fills.title) {
      inLabels = true;
      titleFill = f;
    } else if (layer.class === 'ColorShapeLayer' && box) {
      seen[i].boxes.push([box[2], box[3], f[0] - box[0], f[1] - box[1], f[2], f[3]]);
    } else if (layer.class === 'CGDrawingLayer' && titleFill) {
      seen[i].labels.push(box[1] - f[1]);
      titleFill = null;
    }
  }
}

const symbols = {};
cases.forEach((c, i) => {
  const o = seen[i];
  if (!o.boxes.length) return;
  const at = (k) => mean(o.boxes.map((b) => b[k]));
  const [pointSize, styleWeight] = c.size ? [c.size, 'regular'] : styles[c.style];
  const baseline = mean(o.baselines);
  (symbols[c.name] ??= []).push({
    pointSize,
    weight: weights[c.weight ?? styleWeight],
    scale: c.scale,
    width: r2(at(0)),
    height: r2(at(1)),
    baseline: r2(baseline),
    capHeight: r2(2 * (mean(o.labels) + baseline - font.lineCentre(pointSize))),
    drawn: [at(2), at(3), at(4), at(5)].map(r2),
    observed: o.boxes.length,
  });
});
writeFileSync(join(here, 'metrics.json'), JSON.stringify({
  about: `Measured by measure.mjs from the iOS oracle's LabProbes.SymbolProbe and SymbolPhaseProbe (${recordings.map((r) => r.split('/').slice(-3).join('/')).join(', ')}).`,
  symbols,
  labels,
}, null, 1) + '\n');
console.error(`measure: ${Object.keys(symbols).length} cases, ${recordings.length} recordings → metrics.json`);

function addSizes(recording) {
  const metrics = JSON.parse(readFileSync(join(here, 'metrics.json'), 'utf8'));
  const probe = readFileSync(join(here, '..', 'LabProbes', 'Sources', 'SymbolSizeProbe.swift'), 'utf8');
  const names = [...probe.matchAll(/^ {8}"([^"]+)",$/gm)].map((m) => m[1]);
  const reply = readFileSync(recording, 'utf8').split('\n').filter((l) => l.includes('LabProbes.SymbolSizeProbe')).map((l) => JSON.parse(l))
    .filter((l) => l.request?.target === 'LabProbes.SymbolSizeProbe').flatMap((l) => l.replies ?? []).find((r) => r.inspect?.views);
  const layers = reply?.inspect.views.children ?? [];
  if (layers.length !== 3 * names.length) {
    console.error(`measure: ${layers.length} layers for ${names.length} symbols in ${recording}`);
    process.exit(2);
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  const { capHeight } = metrics.symbols.star.find((s) => s.pointSize === 17 && s.weight === 0 && s.scale === 'medium');
  const images = reply.semantics.nodes.filter((n) => n.role === 'image');
  let added = 0;
  names.forEach((name, i) => {
    if (metrics.symbols[name]?.some((s) => s.pointSize === 17 && s.weight === 0 && s.scale === 'medium')) return;
    const [marker, box, glyph] = layers.slice(3 * i, 3 * i + 3).map((l) => l.frame);
    (metrics.symbols[name] ??= []).push({
      pointSize: 17, weight: 0, scale: 'medium', width: r2(box[2]), height: r2(box[3]), baseline: r2(marker[1] + marker[3] - box[1]),
      capHeight, drawn: [glyph[0] - box[0], glyph[1] - box[1], glyph[2], glyph[3]].map(r2), observed: 1,
    });
    if (images.length === names.length) metrics.labels[name] ??= images[i].text;
    added++;
  });
  metrics.sizes = `${added} symbols from LabProbes.SymbolSizeProbe (${recording.split('/').slice(-3).join('/')}).`;
  writeFileSync(join(here, 'metrics.json'), JSON.stringify(metrics, null, 1) + '\n');
  console.error(`measure: ${added} symbols added → metrics.json`);
}
