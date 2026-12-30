// node build.mjs → symbols.json: the SF Symbol table OpenSwiftUI on Linux reads (OPENSWIFTUI_SYMBOLS).
//
// SF Symbols are Apple's and not open, so the table pairs each symbol the samples draw with:
//   - its METRICS and accessibility label, measured on iOS: the box layout gives it, its baseline and cap height.
//     metrics.json is what the samples' captures show (written by measure.mjs from the lab probe LabProbes.SymbolProbe);
//     uikit-metrics.json is what UIImage(systemName:) says at 17 points for four weights and three scales
//     (oracle/metrics/Measure.swift, made by `node build.mjs --measured <its symbols.json>…`);
//   - a STAND-IN drawing from an open icon set (stand-ins.txt says which, icons.json holds the outlines, icons/NOTICE
//     the licences), its path cropped to its ink so that it fills the measured box as the symbol's drawing fills it.
//     Which icon: the one nearest in shape and meaning among those sets, compared with a picture of the symbol.
// A symbol nobody measured is ESTIMATED: the icon's ink at the size other stand-ins have. Such a size says so.
//   node build.mjs --take <node_modules>   refreshes icons.json from the sets' npm packages (--take alone: from own/ only)
// The comparison against the oracle excludes each symbol's box (compare.mjs): only the drawing
// inside differs, by licence.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** SVG path data → absolute M/L/Q/C/Z segments. */
export function absolute(d) {
  // An arc's two flags may stand without a separator ("a1 1 0 011 1"): split off before the numbers are read.
  const number = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?', gap = '[\\s,]*';
  const arc = new RegExp(`(${number}${gap}${number}${gap}${number})${gap}([01])${gap}([01])${gap}(${number}${gap}${number})`, 'g');
  const tokens = d.replace(/[aA][^a-df-zA-Z]*/g, (run) => run[0] + run.slice(1).replace(arc, ' $1 $2 $3 $4 ')).match(new RegExp(`[a-zA-Z]|${number}`, 'g')) ?? [];
  const out = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lastC = null, lastQ = null;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (!/[QT]/i.test(cmd)) lastQ = null;
    switch (cmd.toUpperCase()) {
      case 'M':
        x = ox + num(); y = oy + num(); sx = x; sy = y;
        out.push(['M', x, y]); lastC = null;
        cmd = rel ? 'l' : 'L';
        break;
      case 'L': x = ox + num(); y = oy + num(); out.push(['L', x, y]); lastC = null; break;
      case 'H': x = (rel ? x : 0) + num(); out.push(['L', x, y]); lastC = null; break;
      case 'V': y = (rel ? y : 0) + num(); out.push(['L', x, y]); lastC = null; break;
      case 'C': {
        const c1 = [ox + num(), oy + num()], c2 = [ox + num(), oy + num()];
        x = ox + num(); y = oy + num();
        out.push(['C', ...c1, ...c2, x, y]); lastC = c2;
        break;
      }
      case 'S': {
        const c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
        const c2 = [ox + num(), oy + num()];
        x = ox + num(); y = oy + num();
        out.push(['C', ...c1, ...c2, x, y]); lastC = c2;
        break;
      }
      case 'A': {
        const [rx, ry, turn, large, sweep] = [num(), num(), num(), num(), num()], from = [x, y];
        x = ox + num(); y = oy + num();
        for (const c of arcCurves(from, [Math.abs(rx), Math.abs(ry)], turn * Math.PI / 180, large, sweep, [x, y])) out.push(['C', ...c]);
        lastC = null;
        break;
      }
      case 'Q': case 'T': {
        const q = cmd.toUpperCase() === 'Q' ? [ox + num(), oy + num()] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y];
        x = ox + num(); y = oy + num();
        out.push(['Q', ...q, x, y]); lastQ = q; lastC = null;
        break;
      }
      case 'A': {
        const [rx, ry, turn, large, sweep] = [num(), num(), num(), num(), num()], from = [x, y];
        x = ox + num(); y = oy + num();
        for (const c of arcCurves(from, [Math.abs(rx), Math.abs(ry)], turn * Math.PI / 180, large, sweep, [x, y])) out.push(['C', ...c]);
        lastC = null;
        break;
      }
      case 'Z': out.push(['Z']); x = sx; y = sy; lastC = null; break;
      default: throw new Error(`unsupported path command ${cmd}`);
    }
  }
  return out;
}

/** An SVG arc as cubic curves, a quarter turn at most each (SVG 1.1, F.6.5: endpoint to centre). */
function arcCurves([x1, y1], [rx, ry], turn, large, sweep, [x2, y2]) {
  if (x1 === x2 && y1 === y2) return [];
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const cos = Math.cos(turn), sin = Math.sin(turn), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x = cos * dx + sin * dy, y = cos * dy - sin * dx, over = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2);
  if (over > 1) { rx *= over; ry *= over; }
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * y) ** 2 + (ry * x) ** 2) - 1));
  const cx = k * rx * y / ry, cy = -k * ry * x / rx;
  const start = Math.atan2((y - cy) / ry, (x - cx) / rx);
  let span = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - start;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const mx = cos * cx - sin * cy + (x1 + x2) / 2, my = sin * cx + cos * cy + (y1 + y2) / 2;
  const n = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9)), step = span / n, h = 4 / 3 * Math.tan(step / 4);
  const at = (u, v) => [mx + cos * rx * u - sin * ry * v, my + sin * rx * u + cos * ry * v];
  return Array.from({ length: n }, (_, i) => {
    const a = start + i * step, b = a + step;
    return [...at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), ...at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)),
      ...(i === n - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b)))];
  });
}

/** The ink's bounds: on-curve points and points sampled along each curve. */
export function bounds(segments) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, px = 0, py = 0;
  const add = (x, y) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  for (const s of segments) {
    if (s[0] === 'C') {
      for (let k = 1; k <= 32; k++) {
        const t = k / 32, u = 1 - t;
        add(u * u * u * px + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t * t * t * s[5],
          u * u * u * py + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t * t * t * s[6]);
      }
    }
    if (s[0] === 'Q') {
      for (let k = 1; k <= 32; k++) {
        const t = k / 32, u = 1 - t;
        add(u * u * px + 2 * u * t * s[1] + t * t * s[3], u * u * py + 2 * u * t * s[2] + t * t * s[4]);
      }
    }
    if (s[0] !== 'Z') { px = s[s.length - 2]; py = s[s.length - 1]; add(px, py); }
  }
  return [minX, minY, maxX - minX, maxY - minY];
}

/** The npm packages the stand-ins come from: a set's icons, and what its drawings are named there. */
const sets = {
  material: '@material-symbols/svg-400/outlined',
  'material-rounded': '@material-symbols/svg-400/rounded',
  bootstrap: 'bootstrap-icons/icons',
  fluent: '@fluentui/svg-icons/icons',
  ionicons: 'ionicons/dist/svg',
  phosphor: '@phosphor-icons/core/assets/regular',
  'phosphor-bold': '@phosphor-icons/core/assets/bold',
  'phosphor-fill': '@phosphor-icons/core/assets/fill',
};
/** Drawn here, where no set has one; and the numbers and currency signs of the Inter font. */
const local = { own: join(here, 'own'), inter: join(here, 'inter') };

/** An icon's outline as paths: every shape the pool's packages use is filled, or it is refused. */
function outline(svg, icon) {
  if (/\sstroke=|stroke:|ionicon-stroke|\stransform=/.test(svg)) throw new Error(`${icon} is drawn with strokes or transforms`);
  const value = (a, k) => Number(a.match(new RegExp(`\\s${k}="([^"]+)"`))?.[1] ?? 0);
  const paths = [...svg.matchAll(/<(path|circle|ellipse|rect|polygon)(\s[^>]*?)\/?>/g)].filter(([, , a]) => !/fill="none"/.test(a)).map(([, kind, a]) => {
    if (kind === 'path') return a.match(/\sd="([^"]+)"/)[1];
    if (kind === 'polygon') return `M${a.match(/\spoints="([^"]+)"/)[1].trim().split(/\s+/).join('L')}Z`;
    if (kind === 'rect') {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => value(a, k)), r = Math.min(value(a, 'rx') || value(a, 'ry'), w / 2, h / 2);
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    const cx = value(a, 'cx'), cy = value(a, 'cy'), rx = value(a, 'r') || value(a, 'rx'), ry = value(a, 'r') || value(a, 'ry');
    return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 1 ${2 * rx} 0a${rx} ${ry} 0 1 1 ${-2 * rx} 0Z`;
  });
  return { paths, ...(/fill-rule="evenodd"/.test(svg) ? { evenOdd: true } : {}) };
}

/** stand-ins.txt: symbol name → set/icon (Material Symbols outlined where no set is named). */
function listed() {
  const map = new Map();
  for (const line of readFileSync(join(here, 'stand-ins.txt'), 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [name, icon] = line.split(' ');
    map.set(name, /[/(]/.test(icon) ? icon : `material/${icon}`);
  }
  return map;
}

// How the symbols that were measured are sized, at 17 points: a point of ink per unit of a 24-unit icon (the
// star and the share arrow at medium scale, the globe at large; the chevrons' small against medium), and what
// the box keeps around the ink. An icon is centred on the text's capitals (their height: 11.74).
const scales = { small: 0.74, medium: 0.93, large: 1.083 };
const estimate = ([, , w, h], unit) => Object.entries(scales).map(([scale, k]) => {
  const [iw, ih] = [w * unit * k, h * unit * k], [px, py] = [1.67, 1.17];
  return { pointSize: 17, weight: 0, scale, width: round(iw + 2 * px), height: round(ih + 2 * py), baseline: round(py + ih / 2 + 11.74 / 2),
    capHeight: 11.74, drawn: [px, py, iw, ih].map(round), estimated: true };
});
/** The scales a measured symbol was not measured at, from one it was. */
const completed = (sizes) => [...sizes, ...Object.keys(scales).filter((scale) => sizes.length && !sizes.some((s) => s.scale === scale)).map((scale) => {
  const from = sizes.find((s) => s.weight === 0) ?? sizes[0], k = scales[scale] / scales[from.scale], cap = from.capHeight / 2;
  return { ...from, scale, width: round(from.width * k), height: round(from.height * k), baseline: round((from.baseline - cap) * k + cap),
    drawn: from.drawn?.map((v) => round(v * k)), observed: undefined, estimated: true };
})];

/** `segments` moved and stretched from one box onto another. */
const placed = (segments, [x, y, w, h], [X, Y, W, H]) => segments.map(([c, ...n]) => [c, ...n.map((v, i) => i % 2 ? Y + (v - y) * H / h : X + (v - x) * W / w)]);
/** Twice the area a path goes round, its sign the way it goes. */
function turning(segments) {
  let sum = 0, x = 0, y = 0, from = [0, 0];
  for (const s of segments) {
    const [u, v] = s[0] === 'Z' ? from : s.slice(-2);
    if (s[0] === 'M') from = [u, v]; else sum += x * v - u * y;
    [x, y] = [u, v];
  }
  return sum;
}
const frames = {
  circle: (r) => `M${50 - r} 50a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`,
  square: (r) => { const c = r - 28; return `M${50 - r + c} ${50 - r}h${2 * (r - c)}a${c} ${c} 0 0 1 ${c} ${c}v${2 * (r - c)}a${c} ${c} 0 0 1 ${-c} ${c}h${-2 * (r - c)}a${c} ${c} 0 0 1 ${-c} ${-c}v${-2 * (r - c)}a${c} ${c} 0 0 1 ${c} ${-c}Z`; },
};
/** What stands in for a symbol: an icon's outline, or another symbol's in a frame or struck through. */
function drawing(icon, list, drawn) {
  const [, kind, filled, name, at] = icon.match(/^(circle|square|slash)(-fill)?\((.+)\)(.*)$/) ?? [];
  if (!kind) return { segments: drawn[icon].paths.flatMap((d) => absolute(d)), evenOdd: drawn[icon].evenOdd };
  const glyph = drawing(name.includes('/') ? name : list.get(name), list, drawn), box = bounds(glyph.segments);
  if (kind === 'slash') {
    const [, , w, h] = box, side = Math.max(w, h), inside = placed(glyph.segments, box, [50 - 46 * w / side, 50 - 46 * h / side, 92 * w / side, 92 * h / side]);
    // Round the same way as the outline, so that the bar covers it rather than cutting it.
    const bar = ['M3 8L8 3L97 92L92 97Z', 'M3 8L92 97L97 92L8 3Z'].map((d) => absolute(d)).find((b) => turning(b) * (turning(inside) || 1) > 0);
    return { segments: [...inside, ...bar], evenOdd: glyph.evenOdd };
  }
  const [x, y, w, h] = at.split(',').map((v) => v * 100), [, , bw, bh] = box, fit = Math.min(w / bw, h / bh);
  const inside = placed(glyph.segments, box, [x + (w - bw * fit) / 2, y + (h - bh * fit) / 2, bw * fit, bh * fit]);
  return { segments: [...absolute(frames[kind](50)), ...(filled ? [] : absolute(frames[kind](42))), ...inside], evenOdd: true };
}

/** What the oracle's samples measured, then UIKit's measures (oracle/metrics) for the weights and scales they have not.
    A sample whose ink starts at the box's edge saw a symbol of several layers: the box, not the ink. */
const measured = (name, sizes, more) => [...sizes.filter((s) => !(s.drawn?.[0] === 0 && more.length)), ...more.map(([weight, scale, width, height, baseline, ...drawn]) =>
  ({ pointSize: 17, weight, scale, width, height, baseline, capHeight: 11.74, drawn })).filter((m) => !sizes.some((s) => s.weight === m.weight && s.scale === m.scale && s.pointSize === 17))];
/** A size as the table holds it: a row, as there are seventeen thousand. What is estimated says so at its end. */
const row = (s) => [s.pointSize, s.weight, s.scale, s.width, s.height, s.baseline, s.capHeight, ...(s.drawn ?? [0, 0, s.width, s.height]), ...(s.exact ?? []), ...(s.estimated ? ['estimated'] : [])];
/** The side of the square an icon of a set is drawn in. */
// A composed drawing (`circle(…)`) is a hundred wide, a circle twenty of the twenty-four an icon has.
const unit = (icon) => icon.includes('(') ? 120 : ({ material: 960, bootstrap: 16, fluent: 24, ionicons: 512, phosphor: 256, own: 24, inter: 24 })[icon.split(/[-/]/)[0]];

const round = (v) => Math.round(v * 1000) / 1000;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const icons = join(here, 'icons.json');
  if (process.argv[2] === '--measured') {
    const value = { light: -0.4, regular: 0, semibold: 0.3, bold: 0.4 };
    const lines = Object.entries(Object.assign({}, ...process.argv.slice(3).map((file) => JSON.parse(readFileSync(file, 'utf8')).symbols))).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, sizes]) => `  ${JSON.stringify(name)}: ${JSON.stringify(
      sizes.map((s) => {
        // SwiftUI lays an image out by its alignment rectangle's width: a badge or a slash hangs over (swiftui.json: 1129 symbols at three scales).
        const [, left, , right] = s.insets ?? [0, 0, 0, 0], [x, ...ink] = s.ink;
        return [value[s.weight], s.scale, ...[s.size[0] - left - right, s.size[1], s.size[1] - s.baseline, x - left, ...ink].map(round)];
      }))}`);
    writeFileSync(join(here, 'uikit-metrics.json'), `{\n "about": "UIImage(systemName:) at 17 points, measured on iOS (oracle/metrics/Measure.swift): weight, scale, width without what hangs over, height, baseline from the top, and the ink's x, y, width, height.",\n "symbols": {\n${lines.join(',\n')}\n }\n}\n`);
  }
  if (process.argv[2] === '--take') {
    // With no folder: the drawings made here only, the others as they were taken.
    const before = JSON.parse(readFileSync(icons, 'utf8')).icons, taken = {};
    for (const icon of [...new Set([...listed().values()].map((icon) => icon.match(/\((\w+\/.+)\)/)?.[1] ?? icon))].filter((icon) => !icon.includes('(')).sort()) {
      const [set, name] = icon.split('/');
      if (!local[set] && before[icon] && (!process.argv[3] || !existsSync(join(process.argv[3], sets[set])))) { taken[icon] = before[icon]; continue; }
      const file = [name, name.replace(/-fill$/, '')].map((n) => join(local[set] ?? join(process.argv[3], sets[set]), `${n}.svg`)).find(existsSync);
      if (!file) { console.error(`build: no icon ${icon}`); process.exit(1); }
      taken[icon] = outline(readFileSync(file, 'utf8'), icon);
    }
    writeFileSync(icons, JSON.stringify({ about: 'Outlines of open icon sets, path data unchanged; whose they are and their licences: icons/NOTICE.', icons: taken }, null, 1) + '\n');
  }
  const metrics = JSON.parse(readFileSync(join(here, 'metrics.json'), 'utf8'));
  const uikit = JSON.parse(readFileSync(join(here, 'uikit-metrics.json'), 'utf8')).symbols;
  const exact = JSON.parse(readFileSync(join(here, 'exact-metrics.json'), 'utf8')).symbols;
  const symbols = {};
  const drawn = JSON.parse(readFileSync(icons, 'utf8')).icons;
  const colors = JSON.parse(readFileSync(join(here, 'own-colors.json'), 'utf8')).colors;
  const ownColor = Object.fromEntries(Object.entries(colors).flatMap(([color, names]) => names.map((name) => [name, color])));
  const list = listed();
  for (const [name, icon] of list) {
    const { segments, evenOdd } = drawing(icon, list, drawn), box = bounds(segments);
    // Three thousand steps across the icon are more than any screen shows.
    const digits = 10 ** Math.max(0, 3 - Math.floor(Math.log10(Math.max(box[2], box[3])))), at = (v) => Math.round(v * digits) / digits;
    // What other sizes are scaled from: at 17 points a size is already rounded.
    const sizes = measured(name, metrics.symbols[name] ?? [], uikit[name] ?? []).map((s) => (s.pointSize === 17 && exact[name]?.[`${s.weight} ${s.scale}`] ? { ...s, exact: exact[name][`${s.weight} ${s.scale}`] } : s));
    symbols[name] = { viewBox: box.map(at), path: segments.map(([c, ...n]) => c + n.map(at).join(' ')).join(' '), ...(evenOdd ? { evenOdd } : {}), ...(ownColor[name] ? { color: ownColor[name] } : {}),
      label: metrics.labels?.[name], sizes: (sizes.length ? completed(sizes) : estimate(box, 24 / unit(icon))).map(row) };
  }
  // One number that is none makes the whole file unreadable, and every symbol with it.
  const broken = Object.keys(symbols).filter((name) => symbols[name].sizes.flat().some((v) => typeof v === 'number' && !Number.isFinite(v)) || /NaN|undefined|Infinity/.test(symbols[name].path));
  if (broken.length) { console.error(`build: no size for ${broken.join(', ')}`); process.exit(1); }
  // One symbol a line.
  const about = 'Generated by build.mjs: SF Symbol metrics measured on the iOS oracle, or "estimated" where iOS has no such symbol; stand-in drawings from open icon sets (icons/NOTICE).';
  const lines = Object.entries(symbols).map(([name, symbol]) => `  ${JSON.stringify(name)}: ${JSON.stringify(symbol)}`);
  const undrawn = Object.keys(uikit).filter((name) => !symbols[name]).sort();
  writeFileSync(join(here, 'symbols.json'), `{\n "about": ${JSON.stringify(about)},\n "undrawn": ${JSON.stringify(undrawn)},\n "symbols": {\n${lines.join(',\n')}\n }\n}\n`);
  console.error(`build: ${Object.keys(symbols).length} symbols (${Object.keys(symbols).filter((name) => metrics.symbols[name]?.length || uikit[name]).length} measured) → symbols.json`);
}
