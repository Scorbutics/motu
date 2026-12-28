// The painter: each frame's display list (the fork's Docs/BinaryDisplayList.md) drawn by Skia (CanvasKit) on
// a WebGL canvas of its own, or on the CPU where there is no WebGL, and sent to the page as an ImageBitmap.
// What it draws, and how, is the Linux renderer's (swift/linux-renderer Paint.swift): the same glyph
// positions (HarfBuzz shapes the same font), shadows as Gaussians of their radius.
import CanvasKitInit from './canvaskit.mjs';
import { decodeDisplayList } from './display-list.js';

let CK, gr, surface, canvas, provider, paint;
const WEIGHTS = [300, 400, 500, 600, 700, 800, 900];
const typefaces = new Map(); // weight → typeface, and an app's own font by its file's path
const fonts = new Map(); // weight|size|italic → font
const texts = new Map(); // the same|text → {glyphs, positions}
const paths = new Map(); // evenOdd|SVG data → path
const blurs = new Map(); // sigma → mask filter
const images = new Map(); // file → image
let app = null; // whose bundle the frame's pictures are in, of the module's apps
const packs = new Map(); // module → its files, not here yet
const recorded = []; // display lists to draw before the app does

/** Caches of what frames draw, kept while small: an app that draws ever new text would fill them. */
const cached = (map, key, make, limit = 4000) => {
  let v = map.get(key);
  if (v === undefined) {
    if (map.size >= limit) { for (const old of map.values()) old?.delete?.(); map.clear(); }
    map.set(key, (v = make()));
  }
  return v;
};

async function start(base) {
  const at = (f) => new URL(f, base);
  const [kit, all, bytes] = await Promise.all([
    CanvasKitInit({ locateFile: (f) => at(f).href }),
    fetch(at('files.json')).then((r) => r.json()),
    fetch(at('files.bin')).then((r) => r.arrayBuffer()),
  ]);
  CK = kit;
  const index = all.files;
  canvas = new OffscreenCanvas(1, 1);
  provider = CK.TypefaceFontProvider.Make();
  for (const w of WEIGHTS) {
    const [from, length] = index[`/fonts/Inter-${w}.ttf`];
    const data = bytes.slice(from, from + length);
    typefaces.set(w, CK.Typeface.MakeTypefaceFromData(data));
    provider.registerFont(data, `Inter${w}`);
  }
  // The apps' own fonts and the emoji (stage.mjs --fonts, --emoji): the engine names a run's by its file.
  paint = new CK.Paint();
  paint.setAntiAlias(true);
  await unpack(index, bytes);
  for (const [name, its] of Object.entries(all.apps)) packs.set(name, { its, get: () => fetch(at(`${name}.bin`)).then((r) => r.arrayBuffer()) });
}

/** The files of a launched app that were kept apart (stage.mjs --apart): null when they are here, or the wait for them.
 * An island's frame names no app: all of them. */
function bring(name) {
  if (!name) return packs.size ? Promise.all([...packs.keys()].map(bring)) : null;
  const pack = packs.get(name);
  if (!pack) return null;
  return (pack.wait ??= pack.get().then((bytes) => unpack(pack.its, bytes)).catch((e) => console.error(`motu ios-wasm: ${name}'s files:`, e)).then(() => {
    packs.delete(name);
    setTimeout(warm, 0, recorded);
  }));
}

/** A pack's fonts, pictures and recorded frames, made ready to draw. */
async function unpack(index, bytes) {
  for (const [path, [from, length]] of Object.entries(index)) if (path.startsWith('/app-fonts/') || path === '/fonts/Emoji.ttf') {
    const data = bytes.slice(from, from + length), typeface = CK.Typeface.MakeTypefaceFromData(data);
    if (typeface) { typefaces.set(path, typeface); provider.registerFont(data, path); }
  }
  // Every picture of the apps, decoded before the first frame: none pops in late.
  await Promise.all(Object.entries(index).filter(([p]) => /\.(png|jpe?g|webp|gif)$/i.test(p)).map(async ([path, [from, length]]) => {
    try {
      let bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes, from, length)]));
      // A photo many times the screen's pixels is kept at twice them: a 19-megapixel one is 77 MB on the GPU.
      const most = Math.max(bitmap.width, bitmap.height);
      if (most > 2400) {
        const small = await createImageBitmap(bitmap, { resizeWidth: Math.round((bitmap.width * 2400) / most), resizeHeight: Math.round((bitmap.height * 2400) / most), resizeQuality: 'high' });
        bitmap.close();
        bitmap = small;
      }
      // Its pixels, by hand: CanvasKit's own way from a bitmap makes an element, which a worker has not.
      const { width, height } = bitmap;
      const g = new OffscreenCanvas(width, height).getContext('2d');
      g.drawImage(bitmap, 0, 0);
      bitmap.close();
      images.set(path, CK.MakeImage({ width, height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }, g.getImageData(0, 0, width, height).data, 4 * width));
    } catch (e) { console.warn(`motu ios-wasm: ${path}: ${e.message}`); }
  }));
  for (const file of Object.keys(index).filter((p) => images.has(p))) recorded.push({ scale: 1, items: [{ kind: 'image', opacity: 1, frame: [0, 0, 60, 40], image: file }] });
  const frames = Object.keys(index).filter((p) => p.startsWith('/warm/'));
  for (const path of frames) recorded.push(decodeDisplayList(new Uint8Array(bytes.slice(index[path][0], index[path][0] + index[path][1]))));
}

function sized(width, height) {
  if (surface && canvas.width === width && canvas.height === height) return;
  surface?.delete();
  canvas.width = width;
  canvas.height = height;
  if (gr === undefined) {
    const handle = CK.GetWebGLContext(canvas);
    gr = handle ? CK.MakeWebGLContext(handle) : null;
  }
  surface = gr ? CK.MakeOnScreenGLSurface(gr, width, height, CK.ColorSpace.SRGB) : CK.MakeSWCanvasSurface(canvas);
  if (!surface) throw new Error('Skia has no surface to draw on');
}

// ---- Drawing one item

const color = (c, alpha = 1) => CK.Color4f(c.red, c.green, c.blue, c.alpha * alpha);
let verbs = new Uint8Array(64), numbers = new Float32Array(256);
const grown = (a) => { const more = new a.constructor(a.length * 2); more.set(a); return more; };
/** The path of SVG data as the engine writes it (absolute M L Q C Z, plain numbers), without Skia's reader of
 * SVG text: what moves is new data every frame. Anything else: null, and Skia reads it. */
function plain(svg) {
  let v = 0, n = 0, at = 0, due = 0;
  const end = svg.length;
  while (at < end) {
    let c = svg.charCodeAt(at);
    if (c === 32) { at++; continue; }
    if (c >= 65) {
      if (due) return null;
      if (v === verbs.length) verbs = grown(verbs);
      if (c === 77) { verbs[v++] = CK.MOVE_VERB; due = 2; }
      else if (c === 76) { verbs[v++] = CK.LINE_VERB; due = 2; }
      else if (c === 81) { verbs[v++] = CK.QUAD_VERB; due = 4; }
      else if (c === 67) { verbs[v++] = CK.CUBIC_VERB; due = 6; }
      else if (c === 90) verbs[v++] = CK.CLOSE_VERB;
      else return null;
      at++;
      continue;
    }
    if (!due) return null;
    let sign = 1, value = 0, unit = 0;
    if (c === 45) { sign = -1; c = svg.charCodeAt(++at); }
    const from = at;
    while (at < end) {
      if (c === 46 && !unit) unit = 1;
      else if (c >= 48 && c <= 57) { value = value * 10 + (c - 48); unit *= 10; }
      else if (c === 32 || c >= 65 && c !== 69 && c !== 101) break;
      else return null;
      c = svg.charCodeAt(++at);
    }
    if (at === from) return null;
    if (n === numbers.length) numbers = grown(numbers);
    numbers[n++] = (sign * value) / (unit || 1);
    due--;
  }
  return v && !due ? CK.Path.MakeFromVerbsPointsWeights(verbs.subarray(0, v), numbers.subarray(0, n)) : null;
}
const path = (svg, evenOdd) => cached(paths, (evenOdd ? 'E' : 'N') + svg, () => {
  const p = plain(svg) ?? CK.Path.MakeFromSVGString(svg) ?? new CK.Path();
  p.setFillType(evenOdd ? CK.FillType.EvenOdd : CK.FillType.Winding);
  p.box = p.getBounds().slice();
  return p;
});

/** A clip that is an upright rectangle (a scroll view's) as one, or null: it moves with every frame of a
 * scroll, and Skia clips to a rectangle without reading a path. */
const RECT = /^M(\S+) (\S+) L(\S+) (\S+) L(\S+) (\S+) L(\S+) (\S+) Z$/;
function rectangle(svg) {
  const m = RECT.exec(svg);
  if (!m || m[2] !== m[4] || m[3] !== m[5] || m[6] !== m[8] || m[7] !== m[1]) return null;
  const [l, t, r, b] = [+m[1], +m[2], +m[3], +m[6]];
  return l <= r && t <= b ? CK.LTRBRect(l, t, r, b) : null;
}

function clip(sk, c) {
  const rect = rectangle(c.path);
  if (rect) sk.clipRect(rect, CK.ClipOp.Intersect, true);
  else sk.clipPath(path(c.path, c.evenOdd ?? false), CK.ClipOp.Intersect, true);
}

/** The CSS weight of a Font.Weight value, as the engine reads it (PlatformFontFace.cssWeight), to the nearest face. */
const STOPS = [[-0.8, 100], [-0.6, 200], [-0.4, 300], [0, 400], [0.23, 500], [0.3, 600], [0.4, 700], [0.56, 800], [0.62, 900]];
function face(weight) {
  let css = STOPS.at(-1)[1];
  if (weight <= STOPS[0][0]) css = 100;
  else for (let i = 1; i < STOPS.length; i++) if (weight <= STOPS[i][0]) {
    const [a, b] = [STOPS[i - 1], STOPS[i]];
    css = a[1] + ((weight - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    break;
  }
  return Math.min(900, Math.max(300, Math.round(css / 100) * 100));
}

function shaped(text, family, size) {
  const style = new CK.ParagraphStyle({ textStyle: { fontFamilies: [family], fontSize: size, color: CK.BLACK } });
  const builder = CK.ParagraphBuilder.MakeFromFontProvider(style, provider);
  builder.addText(text);
  const p = builder.build();
  p.layout(1e6);
  const runs = p.getShapedLines().flatMap((line) => line.runs.map((r) => {
    const positions = new Float32Array(r.glyphs.length * 2);
    for (let i = 0; i < r.glyphs.length; i++) { positions[2 * i] = r.positions[2 * i]; positions[2 * i + 1] = r.positions[2 * i + 1] - line.baseline; }
    return { glyphs: new Uint16Array(r.glyphs), positions };
  }));
  // Built glyphs sit at their line's baseline or at 0, by Skia's version: 0 is what is drawn from here.
  for (const r of runs) if (r.positions.length && Math.abs(r.positions[1]) > size / 4) { const y = r.positions[1]; for (let i = 1; i < r.positions.length; i += 2) r.positions[i] -= y; }
  p.delete();
  builder.delete();
  return runs;
}

/** The words waiting to be drawn together: a call into Skia costs more than the glyphs of a word do. */
const batch = { font: null, tint: null, glyphs: new Uint16Array(512), at: new Float32Array(1024), n: 0 };
function flushText(sk) {
  if (batch.n) sk.drawGlyphs(batch.glyphs.subarray(0, batch.n), batch.at.subarray(0, batch.n * 2), 0, 0, batch.font, paint);
  batch.n = 0;
}

const sameColor = (a, b) => a === b || (!!a && !!b && a.red === b.red && a.green === b.green && a.blue === b.blue && a.alpha === b.alpha);
const BLACK = { red: 0, green: 0, blue: 0, alpha: 1 };

function text(sk, item, dx, dy, tint) {
  batch.font = batch.tint = null;
  for (const run of item.glyphs ?? []) {
    if (!run.text) continue;
    const own = typefaces.has(run.font) ? run.font : null, weight = own ?? face(run.weight), key = `${weight}|${run.pointSize}|${run.italic ? 1 : 0}`;
    const font = cached(fonts, key, () => {
      const f = new CK.Font(typefaces.get(weight), run.pointSize);
      f.setSubpixel(true);
      f.setHinting(CK.FontHinting.None);
      f.setEdging(CK.FontEdging.AntiAlias);
      if (run.italic) f.setSkewX(-0.2);
      return f;
    });
    const ink = run.color ?? item.color ?? BLACK;
    if (font !== batch.font || (!tint && !sameColor(ink, batch.tint))) {
      flushText(sk);
      batch.font = font;
      batch.tint = ink;
      if (!tint) paint.setColor(color(ink, item.opacity));
    }
    const x = dx + run.x, y = dy + run.baseline;
    for (const r of cached(texts, `${key}|${run.text}`, () => shaped(run.text, own ?? `Inter${weight}`, run.pointSize))) {
      const count = r.glyphs.length;
      if (batch.n + count > batch.glyphs.length) {
        flushText(sk);
        if (count > batch.glyphs.length) { batch.glyphs = new Uint16Array(count); batch.at = new Float32Array(count * 2); }
      }
      batch.glyphs.set(r.glyphs, batch.n);
      for (let i = 0; i < count; i++) {
        batch.at[2 * (batch.n + i)] = x + r.positions[2 * i];
        batch.at[2 * (batch.n + i) + 1] = y + r.positions[2 * i + 1];
      }
      batch.n += count;
    }
  }
  flushText(sk);
}

function shape(sk, item) {
  const [x, y, w, h] = item.frame;
  if (item.outline === 'path') { if (item.path) sk.drawPath(path(item.path, item.evenOdd), paint); return; }
  const rect = CK.XYWHRect(x, y, w, h);
  if (item.outline === 'roundedRect') { const r = Math.min(item.cornerRadius ?? 0, w / 2, h / 2); sk.drawRRect(CK.RRectXY(rect, r, r), paint); }
  else if (item.outline === 'ellipse') sk.drawOval(rect, paint);
  else sk.drawRect(rect, paint);
}

function shader(g, opacity) {
  const colors = g.stops.map((s) => color(s.color, opacity)), at = g.stops.map((s) => s.location), clamp = CK.TileMode.Clamp;
  if (g.kind === 'linear') return CK.Shader.MakeLinearGradient(g.start, g.end, colors, at, clamp);
  if (g.kind === 'radial') {
    const m = (g.aspect ?? 1) !== 1 ? CK.Matrix.scaled(1, g.aspect, g.center[0], g.center[1]) : undefined;
    return CK.Shader.MakeTwoPointConicalGradient(g.center, g.startRadius ?? 0, g.center, g.endRadius ?? 0, colors, at, clamp, m);
  }
  const degrees = (r) => (r * 180) / Math.PI;
  return CK.Shader.MakeSweepGradient(g.center[0], g.center[1], colors, at, clamp, undefined, 0, degrees(g.startAngle ?? 0), degrees(g.endAngle ?? 2 * Math.PI));
}

function image(sk, item) {
  if (!item.image) return; // One the engine has no file for.
  const picture = images.get(item.image) ?? images.get(item.image.replace('/App.app/', `/bundles/${app}/`));
  if (!picture) return;
  const [x, y, w, h] = item.frame;
  paint.setColor(CK.Color4f(0, 0, 0, item.opacity));
  // A template image: its shape in the tint's colour.
  const filter = item.tone ? CK.ColorFilter.MakeMatrix(item.tone) : item.color ? CK.ColorFilter.MakeBlend(color(item.color), CK.BlendMode.SrcIn) : null;
  if (filter) paint.setColorFilter(filter);
  sk.drawImageRectOptions(picture, CK.XYWHRect(0, 0, picture.width(), picture.height()), CK.XYWHRect(x, y, w, h), item.isUnsmoothed ? CK.FilterMode.Nearest : CK.FilterMode.Linear, item.isUnsmoothed ? CK.MipmapMode.None : CK.MipmapMode.Linear, paint);
  if (filter) { paint.setColorFilter(null); filter.delete(); }
}

/** What a shadow's caster covers at most, its own clips counted: [left, top, right, bottom], or null for nothing. */
function covered(item) {
  let [l, t, w, h] = item.frame;
  let r = l + w, b = t + h;
  if (item.kind === 'text') {
    // A letter can reach out of its text's frame.
    const out = Math.max(8, ...(item.glyphs ?? []).map((run) => run.pointSize));
    l -= out; t -= out; r += out; b += out;
  } else if (item.outline === 'path' && item.path) {
    [l, t, r, b] = path(item.path, item.evenOdd).box;
  }
  for (const c of item.shadow.clips ?? []) {
    const box = path(c.path, c.evenOdd ?? false).box;
    l = Math.max(l, box[0]); t = Math.max(t, box[1]); r = Math.min(r, box[2]); b = Math.min(b, box[3]);
  }
  return l < r && t < b ? [l, t, r, b] : null;
}

/** Whether a shadow falls where nothing shows it: outside the page, or outside one of its item's clips. */
function unseen(item, [l, t, r, b], page) {
  const { radius, offset } = item.shadow, reach = 3 * radius + 1, x = offset[0] ?? 0, y = offset[1] ?? 0;
  const out = (box) => l + x - reach >= box[2] || r + x + reach <= box[0] || t + y - reach >= box[3] || b + y + reach <= box[1];
  return (page && out(page)) || (item.clips ?? []).some((c) => out(path(c.path, c.evenOdd ?? false).box));
}

/** A caster that is no single shape (a picture, or one its own clips cut): drawn on a layer of its own, which
 * leaves its shadow alone. The layer is as large as the caster, not as the screen: a card whose every piece
 * casts four shadows is a hundred layers, each blurred. */
function castByLayer(sk, item) {
  const box = covered(item);
  if (!box || unseen(item, box, page)) return;
  const { color: c, radius, offset, clips } = item.shadow;
  const filter = CK.ImageFilter.MakeDropShadowOnly(offset[0] ?? 0, offset[1] ?? 0, radius, radius, color(c, item.opacity * (item.color?.alpha ?? 1)), null);
  const layer = new CK.Paint();
  layer.setImageFilter(filter);
  sk.saveLayer(layer, CK.LTRBRect(...box));
  for (const each of clips ?? []) clip(sk, each);
  draw(sk, { ...item, shadow: undefined, gradient: undefined, opacity: 1, color: item.kind === 'image' ? undefined : BLACK, glyphs: item.glyphs?.map((run) => ({ ...run, color: { ...BLACK, alpha: run.color?.alpha ?? 1 } })) });
  sk.restore();
  layer.delete();
  filter.delete();
}

/** Each brightness made what a cubic Bézier's four values make of it (a dark material's), colours kept. */
const CURVE = `uniform shader under; uniform float4 v;
half4 main(float2 p) {
  half4 c = under.eval(p);
  float grey = dot(float3(c.rgb), float3(0.2126, 0.7152, 0.0722)), t = min(1.0, grey), u = 1.0 - t;
  float shown = u*u*u*v.x + 3.0*u*u*t*v.y + 3.0*u*t*t*v.z + t*t*t*v.w;
  return half4(clamp(c.rgb + half(shown - grey), 0.0, 1.0), c.a);
}`;
let curved;

/** What is drawn so far where the item is, blurred by what is there alone (mirrored at its edges): a bar's
 * background, over what scrolls under it. */
function backdrop(sk, item) {
  const [x, y, w, h] = item.frame, { blur, saturation } = item.backdrop, k = drawnScale;
  const l = Math.max(0, Math.floor(x * k)), t = Math.max(0, Math.floor(y * k));
  const r = Math.min(canvas.width, Math.ceil((x + w) * k)), b = Math.min(canvas.height, Math.ceil((y + h) * k));
  if (r <= l || b <= t || !(item.opacity > 0)) return;
  const under = surface.makeImageSnapshot([l, t, r, b]);
  if (!under) return;
  const { Mirror, Decal } = CK.TileMode, reach = 3 * blur;
  let seen = under.makeShaderOptions(Mirror, Mirror, CK.FilterMode.Linear, CK.MipmapMode.None, [1 / k, 0, l / k, 0, 1 / k, t / k, 0, 0, 1]);
  if (item.backdrop.curve?.length === 4 && (curved ??= CK.RuntimeEffect?.Make(CURVE))) {
    const plain = seen;
    seen = curved.makeShaderWithChildren(item.backdrop.curve, [plain]);
    plain.delete();
  }
  // Colours `saturation` times as far from their grey.
  const [R, G, B] = [0.213, 0.715, 0.072].map((v) => v * (1 - saturation));
  const vivid = CK.ColorFilter.MakeMatrix([R + saturation, G, B, 0, 0, R, G + saturation, B, 0, 0, R, G, B + saturation, 0, 0, 0, 0, 0, 1, 0]);
  const soft = CK.ImageFilter.MakeBlur(blur, blur, Decal, null);
  const layer = new CK.Paint(), fill = new CK.Paint();
  layer.setImageFilter(soft);
  layer.setColorFilter(vivid);
  layer.setAlphaf(item.opacity);
  fill.setShader(seen);
  sk.save();
  sk.clipRect(CK.XYWHRect(x, y, w, h), CK.ClipOp.Intersect, true);
  const all = CK.LTRBRect(x - reach, y - reach, x + w + reach, y + h + reach);
  sk.saveLayer(layer, all);
  sk.drawRect(all, fill);
  sk.restore();
  sk.restore();
  for (const made of [fill, layer, soft, vivid, seen, under]) made.delete();
}

function draw(sk, item) {
  if (item.shadow && (item.placement || item.kind === 'image' || item.shadow.clips?.length)) return castByLayer(sk, item);
  if (item.shadow) {
    const { color: c, radius, offset } = item.shadow;
    paint.setColor(color(c, item.opacity * (item.color?.alpha ?? 1)));
    if (radius > 0) paint.setMaskFilter(cached(blurs, radius, () => CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, radius, true)));
    sk.save();
    sk.translate(offset[0] ?? 0, offset[1] ?? 0);
    if (item.kind === 'text') text(sk, item, item.frame[0], item.frame[1], true);
    else shape(sk, item);
    sk.restore();
    paint.setMaskFilter(null);
    return;
  }
  if (item.placement) {
    // Turned or scaled: drawn in its own box, taken to its place.
    const { matrix: [a, b, c, d, x, y], size } = item.placement;
    sk.save();
    sk.concat([a, c, x, b, d, y, 0, 0, 1]);
    draw(sk, { ...item, placement: undefined, frame: [0, 0, ...size] });
    sk.restore();
    return;
  }
  if (item.kind === 'text') return text(sk, item, item.frame[0], item.frame[1], false);
  if (item.kind === 'backdrop') return item.backdrop && backdrop(sk, item);
  if (item.kind === 'image') return image(sk, item);
  if (item.kind !== 'fill') return;
  if (item.gradient) {
    const made = shader(item.gradient, item.opacity);
    paint.setColor(CK.WHITE);
    paint.setShader(made);
    shape(sk, item);
    paint.setShader(null);
    made.delete();
  } else if (item.color) {
    paint.setColor(color(item.color, item.opacity));
    shape(sk, item);
  }
}

function drawClipped(sk, item) {
  const clips = item.clips ?? [];
  if (clips.length) sk.save();
  for (const c of clips) clip(sk, c);
  draw(sk, item);
  if (clips.length) sk.restore();
}

/** CGBlendMode's numbers, from the normal one, as Skia names them (the Linux renderer's list, MotuSkia.cpp). */
const BLENDS = ['SrcOver', 'Multiply', 'Screen', 'Overlay', 'Darken', 'Lighten', 'ColorDodge', 'ColorBurn', 'SoftLight', 'HardLight', 'Difference', 'Exclusion',
  'Hue', 'Saturation', 'Color', 'Luminosity', 'Clear', 'Src', 'SrcIn', 'SrcOut', 'SrcATop', 'DstOver', 'DstIn', 'DstOut', 'DstATop', 'Xor', 'SrcOver', 'Plus'];

/** The item in a drawing whose own clips begin after the first `around`. */
const inner = (item, around) => ({
  ...item,
  clips: item.clips?.slice(around),
  ...(item.projection ? { projection: { ...item.projection, around: Math.max(0, item.projection.around - around) } } : {}),
});
const lessBy = (around) => (b) => ({ ...b, around: Math.max(0, b.around - around) });

function clippedTo(sk, clips, draws) {
  sk.save();
  for (const c of clips ?? []) clip(sk, c);
  draws();
  sk.restore();
}

/** Items in their order. What one blend or blur holds is drawn together, in the clips inside it, then blended or
 * blurred, in those around it (the Linux renderer's Paint.draw). */
function drawAll(sk, items) {
  for (let i = 0; i < items.length;) {
    const item = items[i], blend = item.blends?.[0], blur = item.blur;
    if (blend && (!blur || blur.id > blend.id)) {
      let end = i;
      while (end < items.length && items[end].blends?.[0]?.id === blend.id) end++;
      const inside = items.slice(i, end).map((it) => ({
        ...inner(it, blend.around),
        blends: it.blends.length > 1 ? it.blends.slice(1).map(lessBy(blend.around)) : undefined,
        blur: it.blur && lessBy(blend.around)(it.blur),
      }));
      i = end;
      const layer = new CK.Paint();
      layer.setBlendMode(CK.BlendMode[BLENDS[blend.mode] ?? 'SrcOver']);
      clippedTo(sk, item.clips?.slice(0, blend.around), () => { sk.saveLayer(layer); drawAll(sk, inside); sk.restore(); });
      layer.delete();
    } else if (blur) {
      let end = i;
      while (end < items.length && items[end].blur?.id === blur.id) end++;
      const inside = items.slice(i, end).map((it) => ({ ...inner(it, blur.around), blur: undefined, blends: it.blends?.map(lessBy(blur.around)) }));
      i = end;
      const layer = new CK.Paint(), filter = CK.ImageFilter.MakeBlur(blur.radius, blur.radius, CK.TileMode.Decal, null);
      layer.setImageFilter(filter);
      clippedTo(sk, item.clips?.slice(0, blur.around), () => { sk.saveLayer(layer); drawAll(sk, inside); sk.restore(); });
      layer.delete();
      filter.delete();
    } else {
      i++;
      const p = item.projection;
      if (!p) { drawClipped(sk, item); continue; }
      // Drawn in the clips that are seen in perspective with it, in those that are not.
      clippedTo(sk, item.clips?.slice(0, p.around), () => {
        const m = p.matrix;
        sk.concat([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
        clippedTo(sk, item.clips?.slice(p.around), () => draw(sk, item));
      });
    }
  }
}

let page = null; // the frame's own size, in points
let drawnScale = 1; // its pixels a point

function frame(bytes) {
  const list = decodeDisplayList(bytes);
  page = [0, 0, list.width, list.height];
  drawnScale = list.scale;
  sized(Math.max(1, Math.round(list.width * list.scale)), Math.max(1, Math.round(list.height * list.scale)));
  const sk = surface.getCanvas();
  sk.clear(CK.WHITE);
  sk.save();
  sk.scale(list.scale, list.scale);
  drawAll(sk, list.items);
  sk.restore();
  surface.flush();
  return canvas.transferToImageBitmap();
}

/** What frames would otherwise wait for the first time they draw it, drawn once unseen while the engine
 * loads: every picture (it goes to the GPU), and the frames recorded of these apps that made Skia build a
 * program (record-warm.mjs). One a step: a frame that comes in between is drawn at once. */
function warm(lists) {
  if (!gr || globalThis.motuCold || !lists.length) return;
  const { items, scale } = lists.shift();
  const sk = surface.getCanvas();
  sk.save();
  try {
    sk.scale(scale, scale);
    drawAll(sk, items);
  } catch (e) { console.warn(`motu ios-wasm: not warmed: ${e.message}`); }
  sk.restore();
  surface.flush();
  setTimeout(warm, 0, lists);
}

/** The frames an engine sends on [port], drawn. */
const paints = (port) => {
  port.onmessage = ({ data }) => {
    const wait = bring(data.app);
    return wait ? wait.then(() => draw(data)) : draw(data);
  };
  const draw = (data) => {
    let bitmap = null;
    const began = performance.now();
    app = data.app;
    try { bitmap = frame(data.frame); } catch (e) { console.error('motu ios-wasm: a frame was not drawn:', e); }
    postMessage({ type: 'picture', id: data.id, bitmap, width: bitmap?.width, height: bitmap?.height, ms: performance.now() - began, bytes: data.frame?.length }, bitmap ? [bitmap] : []);
  };
};

onmessage = async ({ data: m }) => {
  if (m.type === 'engine') return paints(m.port);
  if (m.type === 'app') return void bring(m.app);
  if (m.type !== 'start') return;
  try {
    await start(m.base);
    sized(1206, 2622);
  } catch (e) {
    postMessage({ type: 'failed', message: `the painter did not start: ${e?.stack ?? e}` });
    return;
  }
  paints(m.port);
  postMessage({ type: 'ready' });
  warm(recorded);
};
