#!/usr/bin/env node
// Stages the browser build of a lagoon's iOS apps: one directory that `motu lagoon publish --remote
// --native-web <dir>` sends with the lagoon (packages/cli/src/lib/native-web.mjs, `motu-web.json`), or that
// `node stage.mjs --serve <dir>` serves alone to try it.
//
//   node stage.mjs --module <app.wasm> --font <InterVariable.ttf> --out <dir>
//                  [--catalog <name>=<Assets.xcassets>]… [--fonts [<Module>=]<folder>]… [--emoji <NotoColorEmoji.ttf>] [--symbols <symbols.json>]
//                  [--kotlin <dir>] [--file </path>=<file or folder>]… [--dated </path>=<file>]… [--launch <Module>=<arguments>]…
//                  [--bundle <Module>=<folder>]… [--apart yes]
//                  [--model <name>=<model.onnx>… --onnxruntime <onnxruntime-web's dist>]
//                  [--warm <frames>] [--locales en,fr] [--optimize no] [--quality 9]
//
// --locales keeps ICU's data for these languages only (shrink.mjs); without it, every language stays. The
// module is optimised (wasm-opt on the PATH, or WASM_OPT) and loses its function names; `--optimize no` leaves it as built, for a profile.
// --kotlin is the app's Kotlin, a module of its own (packages/ios-kmp's build.sh --wasm). --file puts a file, or a
// folder's, where the app looks for it: its bundle is /App.app (/App.app/Info.plist, /App.app/en.lproj).
// --dated puts a text file whose dates are counted from the day it is opened (page/dated.js), as sample data's are. --launch
// gives one app the process arguments its own code reads, as its Xcode scheme would.
// --bundle is one app's of several in the module (`<Module>.<App>`, as it is launched): what is in the folder is in
// its bundle, for it alone, and its fonts are found by their names.
// --fonts are an app's own (.ttf, .otf), which it names as it does on iOS (UIAppFonts).
// --emoji draws the emoji the module and the --files have (emoji.py), which the text font has none of.
// --warm ships the frames record-warm.mjs kept, which the painter draws before the app opens.
//
// --apart puts what is one app's alone (--bundle, --fonts and --catalog under its module's name, its --warm frames) in a
// pack of its own, <Module>.bin, sent when that app is launched: opening one does not download the others' photos.
//
// --model is one the app's lagoon asks by that name (page-model/), run in the viewer's browser by
// ONNX Runtime: one input, one output, both of 32-bit floats. It is sent when the app first asks it.
//
// PYTHON names a python3 with fonttools (fonts.py). The apps' files (fonts, catalogs, the symbol table) are
// packed in one: files.json, {files: {path: [offset, length]}, apps: {<Module>: the same}}, and files.bin.
import { execFileSync } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { optimize, trimLocales } from './shrink.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = { catalog: [], file: [], fonts: [], bundle: [], model: [], dated: [], launch: [] };
for (let i = 2; i < process.argv.length; i += 2) {
  const [k, v] = [process.argv[i].replace(/^--/, ''), process.argv[i + 1]];
  if (Array.isArray(args[k])) args[k].push(v); else args[k] = v;
}

/** A model is a hundred megabytes of numbers: more would take minutes, for little. */
const MODEL_QUALITY = 5;

if (args.serve) {
  const root = resolve(args.serve), port = Number(args.port ?? 8921);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
  createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
    const file = join(root, name);
    if (relative(root, file).startsWith('..') || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
    const br = existsSync(`${file}.br`);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...(br ? { 'content-encoding': 'br' } : {}) });
    createReadStream(br ? `${file}.br` : file).pipe(res);
  }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
} else await stage();

/** A folder's files that an app can show: an icon is the home screen's, `Preview Assets` Xcode's, and neither the engine nor the painter reads
 *  the pictures of these kinds, so a photo in one is not shown, and is not sent. */
function drawable(dir) {
  return readdirSync(dir, { recursive: true }).map(String).sort().filter((f) =>
    !/\.appiconset(\/|$)|^Preview /.test(f) && !/\.(heic|heif|pdf|svg)$/i.test(f) && statSync(join(dir, f)).isFile());
}

async function stage() {
  for (const k of ['module', 'font', 'out']) if (!args[k]) { console.error(`stage: --${k} is required`); process.exit(2); }
  const models = args.model.map((m) => m.split(/=(.*)/s));
  if (models.length && !args.onnxruntime) { console.error("stage: --model needs --onnxruntime, the folder dist of the npm package onnxruntime-web"); process.exit(2); }
  const out = resolve(args.out);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const f of ['index.html', 'lagoon.js', 'engine-worker.js', 'kotlin.js', 'paint-worker.js']) cpSync(join(here, 'lagoon', f), join(out, f));
  for (const f of ['wasi.js', 'display-list.js', 'dated.js']) cpSync(join(here, 'page', f), join(out, f));

  // CanvasKit's script is not an ES module, which is what a module worker loads.
  const kit = dirname(createRequire(import.meta.url).resolve('canvaskit-wasm/bin/canvaskit.js'));
  writeFileSync(join(out, 'canvaskit.mjs'), `${readFileSync(join(kit, 'canvaskit.js'), 'utf8')}\nexport default CanvasKitInit;\n`);
  cpSync(join(kit, 'canvaskit.wasm'), join(out, 'canvaskit.wasm'));
  const app = join(out, 'app.wasm');
  if (args.locales) {
    const trimmed = trimLocales(readFileSync(args.module), args.locales.split(','));
    writeFileSync(app, trimmed.bytes);
    console.log(`stage: ICU data for ${args.locales}: ${trimmed.kept} of ${trimmed.of} items`);
  } else cpSync(args.module, app);
  if (args.optimize !== 'no') optimize(app, app);

  const packed = [];
  const fonts = mkdtempSync(join(tmpdir(), 'motu-ios-fonts-'));
  execFileSync(process.env.PYTHON ?? 'python3', [join(here, 'fonts.py'), resolve(args.font), fonts], { stdio: 'inherit' });
  for (const f of readdirSync(fonts).sort()) packed.push([`/fonts/${f}`, readFileSync(join(fonts, f))]);
  if (args.emoji) {
    const cut = join(fonts, 'emoji.ttf');
    execFileSync(process.env.PYTHON ?? 'python3', [join(here, 'emoji.py'), resolve(args.emoji), resolve(args.module), cut, ...[...args.file, ...args.bundle].map((f) => f.split(/=(.*)/s)[1])], { stdio: 'inherit' });
    if (existsSync(cut)) packed.push(['/fonts/Emoji.ttf', readFileSync(cut)]);
  }
  rmSync(fonts, { recursive: true });
  packed.push(['/fonts/Inter.ttf', readFileSync(args.font)]);
  for (const each of args.fonts) {
    const [name, dir] = each.includes('=') ? each.split(/=(.*)/s) : ['', each];
    for (const f of readdirSync(dir).filter((f) => /\.(ttf|otf)$/i.test(f)).sort()) packed.push([join('/app-fonts', name, f), readFileSync(join(dir, f))]);
  }
  if (args.symbols) packed.push(['/symbols.json', readFileSync(args.symbols)]);
  if (args.warm) for (const f of readdirSync(args.warm).filter((f) => f.endsWith('.osdl')).sort()) packed.push([`/warm/${f}`, readFileSync(join(args.warm, f))]);
  for (const c of args.catalog) {
    const [name, dir] = c.split(/=(.*)/s);
    for (const f of drawable(dir)) packed.push([`/catalogs/${name}.xcassets/${f}`, readFileSync(join(dir, f))]);
  }
  for (const each of args.bundle) {
    const [name, dir] = each.split(/=(.*)/s);
    for (const f of drawable(dir)) packed.push([/\.(ttf|otf)$/i.test(f) ? `/app-fonts/${name}/${basename(f)}` : `/bundles/${name}/${f}`, readFileSync(join(dir, f))]);
  }
  for (const each of args.file) {
    const [path, source] = each.split(/=(.*)/s);
    if (!statSync(source).isDirectory()) { packed.push([path, readFileSync(source)]); continue; }
    for (const f of readdirSync(source, { recursive: true }).map(String).sort()) if (statSync(join(source, f)).isFile()) packed.push([`${path}/${f}`, readFileSync(join(source, f))]);
  }
  for (const each of args.dated) { const [path, source] = each.split(/=(.*)/s); packed.push([path, readFileSync(source)]); }
  const encoded = ['app.wasm', 'canvaskit.wasm'];
  if (models.length) {
    cpSync(join(here, 'lagoon', 'model-worker.js'), join(out, 'model-worker.js'));
    for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) cpSync(join(args.onnxruntime, f), join(out, 'onnxruntime', f));
    encoded.push('onnxruntime/ort-wasm-simd-threaded.wasm');
    for (const [name, file] of models) {
      cpSync(file, join(out, 'models', `${name}.onnx`));
      encoded.push(`models/${name}.onnx`);
    }
  }
  const pack = (name, files) => {
    const index = {};
    let at = 0;
    for (const [path, bytes] of files) { index[path] = [at, bytes.length]; at += bytes.length; }
    writeFileSync(join(out, `${name}.bin`), Buffer.concat(files.map(([, b]) => b)));
    encoded.push(`${name}.bin`);
    return index;
  };
  const apps = Map.groupBy(packed, ([path]) => (args.apart ? /^\/(?:bundles\/([^/]+)\/|app-fonts\/([^/]+)\/|catalogs\/([^/]+)\.xcassets\/|warm\/([^/.]+)\.)/.exec(path)?.slice(1).find(Boolean) : null) ?? '');
  const common = apps.get('') ?? [];
  apps.delete('');
  writeFileSync(join(out, 'files.json'), JSON.stringify({ models: models.map(([name]) => name), dated: args.dated.map((d) => d.split('=')[0]), launch: Object.fromEntries(args.launch.map((l) => { const [name, list] = l.split(/=(.*)/s); return [name, list.split(/\s+/)]; })), files: pack('files', common), apps: Object.fromEntries([...apps].map(([name, files]) => [name, pack(name, files)])) }));

  if (args.kotlin) {
    cpSync(args.kotlin, join(out, 'kotlin'), { recursive: true });
    encoded.push(...readdirSync(join(out, 'kotlin')).filter((f) => f.endsWith('.wasm')).map((f) => `kotlin/${f}`));
  }
  await Promise.all(encoded.map(async (f) => {
    const bytes = readFileSync(join(out, f));
    const br = await promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: f.startsWith('models/') ? MODEL_QUALITY : Number(args.quality ?? 9), [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
    writeFileSync(join(out, `${f}.br`), br);
    console.log(`stage: ${f} ${(bytes.length / 1e6).toFixed(1)} MB, ${(br.length / 1e6).toFixed(1)} MB sent`);
  }));
  writeFileSync(join(out, 'motu-web.json'), JSON.stringify({ motu: 'native-web-tree/1', renderer: 'index.html?native&bridge&platform=ios', encoded }, null, 2));
}
