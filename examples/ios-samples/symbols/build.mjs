// node build.mjs → symbols.json: the SF Symbol table OpenSwiftUI on Linux reads (OPENSWIFTUI_SYMBOLS).
//
// SF Symbols are Apple's and not open, so the table pairs each symbol the samples draw with:
//   - its METRICS and accessibility label, measured on the iOS oracle (metrics.json, written by measure.mjs from the lab
//     probe LabProbes.SymbolProbe): the box layout gives it, its baseline and cap height;
//   - a STAND-IN drawing from Google's Material Icons (icons/, Apache-2.0, icons/LICENSE), its path
//     cropped to its ink so that it fills the measured box as the symbol's drawing fills it.
// The comparison against the oracle excludes each symbol's box (compare.mjs): only the drawing
// inside differs, by licence.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** symbol name → the Material icon that stands in for it */
export const standIns = {
  globe: 'public',
  'arrow.clockwise': 'refresh',
  'arrow.up.and.down.and.arrow.left.and.right': 'open_with',
  'trophy.fill': 'emoji_events',
  'play.fill': 'play_arrow',
  'pause.fill': 'pause',
  star: 'star_border',
  'chevron.up.chevron.down': 'unfold_more',
  'square.and.arrow.up': 'ios_share',
  magnifyingglass: 'search',
  'chevron.backward': 'arrow_back_ios_new',
};

/** An SVG arc's cubic curves: [x1, y1, x2, y2, x, y] each (the SVG specification's conversion, F.6). */
function arc(x0, y0, rx, ry, turn, large, sweep, x, y) {
  if (!rx || !ry) return [[x0, y0, x, y, x, y]];
  const phi = turn * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2, px = cos * dx + sin * dy, py = cos * dy - sin * dx;
  const grow = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2));
  rx *= grow; ry *= grow;
  const d = (rx * py) ** 2 + (ry * px) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - d) / d));
  const qx = k * rx * py / ry, qy = -k * ry * px / rx;
  const cx = cos * qx - sin * qy + (x0 + x) / 2, cy = sin * qx + cos * qy + (y0 + y) / 2;
  const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-9), step = by / n, t = 4 / 3 * Math.tan(step / 4);
  const at = (u, v) => [cx + cos * rx * u - sin * ry * v, cy + sin * rx * u + cos * ry * v];
  return Array.from({ length: n }, (_, i) => {
    const a = from + i * step, b = a + step;
    return [...at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)),
      ...at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)), ...at(Math.cos(b), Math.sin(b))];
  });
}

/** SVG path data → absolute M/L/C/Z segments. */
export function absolute(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const out = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lastC = null;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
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
        // Its two flags may be packed with what follows them ("0 01.6").
        const [rx, ry, turn] = [num(), num(), num()];
        const flag = () => { const f = tokens[i][0]; tokens[i] = tokens[i].slice(1); if (!tokens[i]) i++; return f === '1'; };
        const large = flag(), sweep = flag(), tx = ox + num(), ty = oy + num();
        for (const c of arc(x, y, rx, ry, turn, large, sweep, tx, ty)) { out.push(['C', ...c]); lastC = null; }
        x = tx; y = ty;
        break;
      }
      case 'Z': out.push(['Z']); x = sx; y = sy; lastC = null; break;
      default: throw new Error(`unsupported path command ${cmd}`);
    }
  }
  return out;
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
    if (s[0] !== 'Z') { px = s[s.length - 2]; py = s[s.length - 1]; add(px, py); }
  }
  return [minX, minY, maxX - minX, maxY - minY];
}

/** The icon's drawn path (the one that is not the 24×24 "fill=none" frame). */
export function iconPath(svg) {
  const paths = [...svg.matchAll(/<path([^>]*)\/>/g)].map((m) => m[1]).filter((a) => !/fill="none"/.test(a));
  // A polygon is a closed path through its points.
  const polygons = [...svg.matchAll(/<polygon([^>]*)\/>/g)].map((m) => m[1].match(/\spoints="([^"]+)"/)[1].trim())
    .map((points) => `M${points.split(/\s+/).join('L')}Z`);
  // A circle is two arcs.
  const circles = [...svg.matchAll(/<circle([^>]*)\/>/g)].map((m) => ['cx', 'cy', 'r'].map((k) => Number(m[1].match(new RegExp(`\\s${k}="([^"]+)"`))[1])))
    .map(([x, y, r]) => `M${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}Z`);
  return [...paths.map((a) => a.match(/\sd="([^"]+)"/)[1]), ...polygons, ...circles].join(' ');
}

const round = (v) => Math.round(v * 1000) / 1000;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const metrics = JSON.parse(readFileSync(join(here, 'metrics.json'), 'utf8'));
  const symbols = {};
  for (const [name, icon] of Object.entries(standIns)) {
    const segments = absolute(iconPath(readFileSync(join(here, 'icons', `${icon}.svg`), 'utf8')));
    const sizes = metrics.symbols[name] ?? [];
    if (!sizes.length) console.error(`build: no measured size for ${name}: it will not be drawn`);
    symbols[name] = {
      // As the oracle reads it (measured with the metrics).
      label: metrics.labels?.[name],
      viewBox: bounds(segments).map(round),
      path: segments.map(([c, ...n]) => c + n.map(round).join(' ')).join(' '),
      sizes,
    };
  }
  writeFileSync(join(here, 'symbols.json'), JSON.stringify({
    about: 'Generated by build.mjs: SF Symbol metrics measured on the iOS oracle, Material Icons stand-ins (Apache-2.0).',
    symbols,
  }, null, 1) + '\n');
  console.error(`build: ${Object.keys(symbols).length} symbols → symbols.json`);
}
