// WHOSE APP A PHONE SHOWS: its name and its icon, read from the app's own files, so the lagoon opens it as a
// phone does — on the app's own icon — without anyone declaring either.
//
//  - Android: the manifest's `android:label` and `android:icon`. An adaptive icon (its layers, vector or
//    raster) is drawn as one SVG, cropped as a launcher crops it; else the densest raster.
//  - iOS: the project's one `*.appiconset`, and the display name of its Info.plist.
//    Its theme's `colorPrimary` too, for the lagoon's own colour when no icon gives one (lagoon-gallery.ts).
//  - `native.name` and `native.icon` in lagoon.config.json win over both, and `native.apps` names each app
//    of a lagoon that shows several, by where it starts.
//
// AN ICON IS ALL OR NOTHING. What this cannot draw exactly (a gradient, a layer-list, a clip path) gives no
// icon, and motu's mark stands in for it: an app's logo half drawn is worse than none.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { androidAppModules, declaredRendererScript, swiftPackageRoot } from './native-inputs.mjs';

/** An icon is in the page itself, on every visit. */
const MAX_ICON_BYTES = 400 * 1024;
const MIME = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' };

const svgUri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
function imageUri(file) {
  const mime = MIME[extname(file).toLowerCase()];
  if (!mime || !existsSync(file) || statSync(file).size > MAX_ICON_BYTES) return null;
  return `data:${mime};base64,${readFileSync(file).toString('base64')}`;
}

// ── a small reader of Android's XML: elements and attributes, which is all a manifest or a drawable is ──
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : ENTITIES[n] ?? m));
export function readXml(text) {
  const root = { tag: '', attrs: {}, children: [], text: '' };
  const open = [root];
  const src = text.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, '');
  for (const m of src.matchAll(/<(\/)?([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g)) {
    const top = open[open.length - 1];
    if (m[5] != null) { top.text += unescape(m[5]); continue; }
    if (m[1]) { if (open.length > 1) open.pop(); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3]);
    const node = { tag: m[2], attrs, children: [], text: '' };
    top.children.push(node);
    if (!m[4]) open.push(node);
  }
  return root;
}
const find = (node, tag) => node.children.find((c) => c.tag === tag);
const readXmlFile = (file) => readXml(readFileSync(file, 'utf8'));

/** The manifest of an application module and its `res` folder: `main`, or `androidMain` (multiplatform). */
function androidSources(module) {
  for (const set of ['main', 'androidMain']) {
    const manifest = resolve(module, 'src', set, 'AndroidManifest.xml');
    if (existsSync(manifest)) return { manifest, res: resolve(module, 'src', set, 'res') };
  }
  return null;
}

/** `@string/app_name`, `@color/brand` … from the default `values` folder; null when it is not there. */
function resourceValue(res, ref, depth = 0) {
  const m = /^@(string|color)\/([\w.]+)$/.exec(ref);
  if (!m || depth > 5) return null;
  const dir = resolve(res, 'values');
  if (!existsSync(dir)) return null;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.xml')).sort()) {
    const resources = find(readXmlFile(resolve(dir, f)), 'resources');
    const hit = resources?.children.find((c) => (c.tag === m[1] || (c.tag === 'item' && c.attrs.type === m[1])) && c.attrs.name === m[2]);
    if (!hit) continue;
    const text = hit.text.trim();
    return text.startsWith('@') ? resourceValue(res, text, depth + 1) : text;
  }
  return null;
}

/** What the module's Gradle file makes of a string (`resValue`): the release build's, when its build types differ. */
function gradleString(module, name) {
  const file = ['build.gradle.kts', 'build.gradle'].map((f) => resolve(module, f)).find(existsSync);
  if (!file) return null;
  const text = readFileSync(file, 'utf8');
  const said = [...text.matchAll(/resValue\s*\(?\s*["']string["']\s*,\s*["'](\w+)["']\s*,\s*["']([^"'\n]*)["']/g)].filter((m) => m[1] === name);
  if (said.length <= 1) return said[0]?.[2] ?? null;
  const at = /\b(?:release|getByName\("release"\)|named\("release"\))\s*\{/.exec(text);
  if (!at) return null;
  let end = at.index + at[0].length;
  for (let depth = 1; depth && end < text.length; end++) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
  return said.find((m) => m.index > at.index && m.index < end)?.[2] ?? null;
}

/** `#RGB`, `#ARGB`, `#RRGGBB`, `#AARRGGBB` or a colour resource, as SVG says it; null when it is neither. */
function color(res, value) {
  const text = value?.startsWith('@android:color/')
    ? { white: '#ffffff', black: '#000000', transparent: '#00000000' }[value.slice(15)]
    : value?.startsWith('@') ? resourceValue(res, value) : value;
  let hex = /^#([\da-f]{3,8})$/i.exec(text ?? '')?.[1];
  if (!hex || hex.length === 5 || hex.length === 7) return null;
  if (hex.length < 6) hex = [...hex].map((c) => c + c).join('');
  return hex.length === 8 ? { fill: `#${hex.slice(2)}`, alpha: parseInt(hex.slice(0, 2), 16) / 255 } : { fill: `#${hex}`, alpha: 1 };
}

class CannotDraw extends Error {}
const num = (v, d) => { const n = v == null ? d : parseFloat(v); if (!Number.isFinite(n)) throw new CannotDraw(String(v)); return n; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function vectorPath(res, a) {
  const paint = (name) => {
    const value = a[`android:${name}Color`];
    if (value == null) return null;
    const c = color(res, value);
    if (!c) throw new CannotDraw(value);
    return { fill: c.fill, alpha: c.alpha * num(a[`android:${name}Alpha`], 1) };
  };
  const d = a['android:pathData'];
  if (!d || /^[@?]/.test(d)) throw new CannotDraw('a path with no data of its own');
  const fill = paint('fill'), stroke = paint('stroke');
  return `<path d="${esc(d)}" fill="${fill ? fill.fill : 'none'}"${fill && fill.alpha < 1 ? ` fill-opacity="${fill.alpha}"` : ''}`
    + (a['android:fillType'] === 'evenOdd' ? ' fill-rule="evenodd"' : '')
    + (stroke ? ` stroke="${stroke.fill}" stroke-width="${num(a['android:strokeWidth'], 0)}" stroke-opacity="${stroke.alpha}" stroke-linecap="${esc(a['android:strokeLineCap'] ?? 'butt')}" stroke-linejoin="${esc(a['android:strokeLineJoin'] ?? 'miter')}"` : '')
    + '/>';
}
function vectorBody(res, node) {
  return node.children.map((c) => {
    if (c.tag === 'path') {
      if (c.children.length || Object.keys(c.attrs).some((k) => k.startsWith('android:trimPath'))) throw new CannotDraw('a path drawn in part, or with a gradient');
      return vectorPath(res, c.attrs);
    }
    if (c.tag !== 'group') throw new CannotDraw(c.tag);
    const g = (k, d) => num(c.attrs[`android:${k}`], d);
    const px = g('pivotX', 0), py = g('pivotY', 0);
    return `<g transform="translate(${g('translateX', 0) + px} ${g('translateY', 0) + py}) rotate(${g('rotation', 0)}) scale(${g('scaleX', 1)} ${g('scaleY', 1)}) translate(${-px} ${-py})">${vectorBody(res, c)}</g>`;
  }).join('');
}

const DENSITY = ['xxxhdpi', 'xxhdpi', 'xhdpi', 'hdpi', 'mdpi', 'nodpi', ''];
/** The files of `@mipmap/x` or `@drawable/x`: its XML (the newest API's), and its densest raster. */
function drawableFiles(res, ref) {
  const m = /^@(mipmap|drawable)\/(\w+)$/.exec(ref ?? '');
  if (!m || !existsSync(res)) return null;
  const dirs = readdirSync(res).filter((d) => d === m[1] || d.startsWith(`${m[1]}-`))
    // The default resources: not another language's, a night one, or a landscape one.
    .filter((d) => d.split('-').slice(1).every((q) => /^(v\d+|\w*dpi)$/.test(q)));
  const api = (d) => Number(/-v(\d+)$/.exec(d)?.[1] ?? 0);
  const xml = dirs.filter((d) => existsSync(resolve(res, d, `${m[2]}.xml`))).sort((a, b) => api(b) - api(a))[0];
  let raster = null;
  for (const q of DENSITY) {
    for (const d of dirs.filter((x) => (q ? x.split('-').includes(q) : x === m[1]))) {
      const f = readdirSync(resolve(res, d)).find((n) => /\.(png|webp|jpe?g)$/i.test(n) && n.replace(/(\.9)?\.\w+$/, '') === m[2]);
      if (f && !/\.9\.png$/i.test(f)) raster ??= resolve(res, d, f);
    }
  }
  return { xml: xml && resolve(res, xml, `${m[2]}.xml`), raster };
}

/** A drawable as SVG content filling a [size] × [size] box. */
function layer(res, ref, size) {
  const flat = color(res, ref);
  if (flat) return `<rect width="${size}" height="${size}" fill="${flat.fill}" fill-opacity="${flat.alpha}"/>`;
  const files = drawableFiles(res, ref);
  if (files?.xml) {
    const root = readXmlFile(files.xml).children[0];
    if (root?.tag === 'color') return layer(res, root.attrs['android:color'], size);
    if (root?.tag === 'inset') {
      const inset = num(/^([\d.]+)%$/.exec(root.attrs['android:inset'] ?? '')?.[1], NaN) / 100;
      return `<g transform="translate(${size * inset} ${size * inset}) scale(${1 - 2 * inset})">${layer(res, root.attrs['android:drawable'], size)}</g>`;
    }
    if (root?.tag !== 'vector' || root.attrs['android:tint'] || root.attrs['android:alpha']) throw new CannotDraw(root?.tag ?? 'nothing');
    const w = num(root.attrs['android:viewportWidth'], NaN), h = num(root.attrs['android:viewportHeight'], NaN);
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${w} ${h}">${vectorBody(res, root)}</svg>`;
  }
  const uri = files?.raster && imageUri(files.raster);
  if (!uri) throw new CannotDraw(String(ref));
  return `<image width="${size}" height="${size}" href="${uri}"/>`;
}

/** `@mipmap/ic_launcher` as a `data:` image, or null. */
export function androidIcon(res, ref) {
  const files = drawableFiles(res, ref);
  if (!files) return null; // another package's (`@android:drawable/sym_def_app_icon`): not this app's own
  if (files.xml) {
    try {
      const root = readXmlFile(files.xml).children[0];
      let svg;
      if (root?.tag === 'adaptive-icon') {
        const part = (tag) => {
          const n = find(root, tag);
          if (!n?.attrs['android:drawable']) throw new CannotDraw(`no ${tag}`);
          return layer(res, n.attrs['android:drawable'], 108);
        };
        // Layers are 108 dp; a launcher shows the 72 in the middle.
        svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72">${part('background')}${part('foreground')}</svg>`;
      } else svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">${layer(res, ref, 108)}</svg>`;
      if (svg.length <= MAX_ICON_BYTES) return svgUri(svg);
    } catch (e) {
      if (!(e instanceof CannotDraw)) throw e;
    }
  }
  return files.raster ? imageUri(files.raster) : null;
}

/** The name and icon of an Android application module. */
export function androidIdentity(module) {
  const src = androidSources(module);
  const manifest = src && find(readXmlFile(src.manifest), 'manifest');
  const app = manifest && find(manifest, 'application');
  if (!app) return {};
  const label = app.attrs['android:label'];
  const generated = label?.startsWith('@string/') && gradleString(module, label.slice(8));
  const said = generated || label;
  const text = said?.startsWith('@') ? resourceValue(src.res, said) : said;
  // `${appName}` is the build's to fill, which this does not run.
  const name = text && !text.includes('${') ? text.replace(/\\(['"@?])/g, '$1').replace(/^"(.*)"$/s, '$1').trim() : '';
  const icon = androidIcon(src.res, app.attrs['android:icon']);
  const colour = themeColor(src.res, app.attrs['android:theme']);
  return { ...(name ? { name } : {}), ...(icon ? { icon } : {}), ...(colour ? { color: colour } : {}) };
}

/** What a new project's theme comes with: nobody's choice. */
const TEMPLATE_COLOURS = new Set(['#6200ee', '#3f51b5', '#008577', '#6750a4', '#bb86fc']);
/** `colorPrimary` of the application's theme, through the app's own parents of it; null when it says none. */
function themeColor(res, ref) {
  const dir = resolve(res, 'values');
  if (!ref?.startsWith('@style/') || !existsSync(dir)) return null;
  const styles = new Map(readdirSync(dir).filter((n) => n.endsWith('.xml'))
    .flatMap((f) => find(readXmlFile(resolve(dir, f)), 'resources')?.children ?? [])
    .filter((c) => c.tag === 'style').map((c) => [c.attrs.name, c]));
  let name = ref.slice(7);
  for (let depth = 0; name && depth < 10; depth++) {
    const style = styles.get(name);
    const said = style?.children.find((c) => c.tag === 'item' && /^(android:)?colorPrimary$/.test(c.attrs.name ?? ''))?.text.trim();
    if (said) {
      const c = color(res, said);
      return c?.alpha === 1 && !TEMPLATE_COLOURS.has(c.fill.toLowerCase()) ? c.fill.toLowerCase() : null;
    }
    // `parent=""` says there is none; no attribute, that the name's own dots do.
    const parent = style?.attrs.parent;
    name = parent != null ? parent.replace(/^@style\//, '') : name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : '';
  }
  return null;
}

const SKIP = new Set(['node_modules', 'build', '.build', 'DerivedData', 'Pods', '.git', '.motu', 'dist']);
/** The name and icon of the iOS app under [root]: only when there is one, since two apps' icons cannot be told apart. */
export function iosIdentity(root) {
  const sets = [], names = new Set();
  const walk = (dir, depth) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) {
        if (e.name.endsWith('.appiconset')) sets.push(p);
        else if (depth < 7 && !SKIP.has(e.name)) walk(p, depth + 1);
      } else if (e.name === 'Info.plist') {
        const n = /<key>CFBundleDisplayName<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(p, 'utf8'))?.[1];
        if (n && !n.includes('$(')) names.add(unescape(n));
      } else if (e.name === 'project.pbxproj') {
        for (const m of readFileSync(p, 'utf8').matchAll(/INFOPLIST_KEY_CFBundleDisplayName = "?([^";]+)"?;/g)) names.add(m[1]);
      }
    }
  };
  try { walk(root, 0); } catch { return {}; }
  let icon = null;
  if (sets.length === 1) {
    let images = [];
    try { images = JSON.parse(readFileSync(resolve(sets[0], 'Contents.json'), 'utf8')).images ?? []; } catch { /* no icon */ }
    const sized = images
      // The plain icon: not the dark or tinted one, nor another device's.
      .filter((i) => i.filename && !i.appearances && !['mac', 'watch', 'car'].includes(i.idiom))
      .map((i) => ({ file: resolve(sets[0], i.filename), px: parseFloat(i.size ?? '0') * parseFloat(i.scale ?? '1') }))
      .sort((a, b) => a.px - b.px);
    // The smallest that is sharp at the size it is shown, else the largest there is.
    for (const i of [...sized.filter((x) => x.px >= 180), ...sized.filter((x) => x.px < 180).reverse()]) if ((icon = imageUri(i.file))) break;
  }
  const name = names.size === 1 ? [...names][0] : '';
  return { ...(name ? { name } : {}), ...(icon ? { icon } : {}) };
}

/** What lagoon.config.json says of an app: `{ name, icon }`, the icon a file beside it. */
function declared(lagoonDir, spec, where) {
  const out = {};
  if (typeof spec?.name === 'string' && spec.name) out.name = spec.name;
  if (typeof spec?.icon === 'string' && spec.icon) {
    const file = resolve(lagoonDir, spec.icon);
    const uri = imageUri(file);
    if (!uri) throw new Error(`lagoon.config.json ${where}.icon: ${basename(file)} ${existsSync(file) ? `is not a PNG, WebP, JPEG or SVG of ${MAX_ICON_BYTES / 1024} kB or less` : `is not there (${file})`}`);
    out.icon = uri;
  }
  return out;
}

/** `{ name?, icon?, apps?: { [start]: { name?, icon? } } }` for the lagoon in [lagoonDir]; empty when it shows no native app. */
export function nativeIdentity(lagoonDir) {
  let native;
  try { native = JSON.parse(readFileSync(resolve(lagoonDir, 'lagoon.config.json'), 'utf8'))?.native; } catch { return {}; }
  if (!native || typeof native !== 'object') return {};
  const script = declaredRendererScript(lagoonDir);
  const modules = androidAppModules(lagoonDir);
  let found = {};
  try {
    if (modules.length === 1) found = androidIdentity(modules[0]);
    else if (!modules.length && script) {
      const root = swiftPackageRoot(dirname(script));
      // Where the Xcode project is, when the renderer's Swift package is not in it.
      const project = typeof native.project === 'string' ? resolve(lagoonDir, native.project) : root;
      if (project) found = iosIdentity(project);
    }
  } catch { /* unreadable: the app opens on motu's mark */ }
  const apps = Object.fromEntries(Object.entries(native.apps ?? {}).map(([start, spec]) => [start, declared(lagoonDir, spec, `native.apps["${start}"]`)]));
  return { ...found, ...declared(lagoonDir, native, 'native'), ...(Object.keys(apps).length ? { apps } : {}) };
}
