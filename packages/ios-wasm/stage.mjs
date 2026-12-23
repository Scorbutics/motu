#!/usr/bin/env node
// Stages the browser build of a lagoon's iOS apps: one directory that `motu lagoon publish --remote
// --native-web <dir>` sends with the lagoon (packages/cli/src/lib/native-web.mjs, `motu-web.json`), or that
// `node stage.mjs --serve <dir>` serves alone to try it.
//
//   node stage.mjs --module <app.wasm> --font <InterVariable.ttf> --out <dir>
//                  [--catalog <name>=<Assets.xcassets>]… [--symbols <symbols.json>]
//                  [--kotlin <dir>] [--file </path>=<file or folder>]…
//                  [--warm <frames>] [--locales en,fr] [--optimize no] [--quality 9]
//
// --locales keeps ICU's data for these languages only (shrink.mjs); without it, every language stays. The
// module is optimised (wasm-opt on the PATH, or WASM_OPT) and loses its function names; `--optimize no` leaves it as built, for a profile.
// --kotlin is the app's Kotlin, a module of its own (packages/ios-kmp's build.sh --wasm). --file puts a file, or a
// folder's, where the app looks for it: its bundle is /App.app (/App.app/Info.plist, /App.app/en.lproj).
// --warm ships the frames record-warm.mjs kept, which the painter draws before the app opens.
//
// PYTHON names a python3 with fonttools (fonts.py). The app's files (fonts, catalogs, the symbol table) are
// packed in one: files.json, {path: [offset, length]}, and files.bin.
import { execFileSync } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { optimize, trimLocales } from './shrink.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = { catalog: [], file: [] };
for (let i = 2; i < process.argv.length; i += 2) {
  const [k, v] = [process.argv[i].replace(/^--/, ''), process.argv[i + 1]];
  if (k === 'catalog' || k === 'file') args[k].push(v); else args[k] = v;
}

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

async function stage() {
  for (const k of ['module', 'font', 'out']) if (!args[k]) { console.error(`stage: --${k} is required`); process.exit(2); }
  const out = resolve(args.out);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const f of ['index.html', 'lagoon.js', 'engine-worker.js', 'kotlin.js', 'paint-worker.js']) cpSync(join(here, 'lagoon', f), join(out, f));
  for (const f of ['wasi.js', 'display-list.js']) cpSync(join(here, 'page', f), join(out, f));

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
  rmSync(fonts, { recursive: true });
  packed.push(['/fonts/Inter.ttf', readFileSync(args.font)]);
  if (args.symbols) packed.push(['/symbols.json', readFileSync(args.symbols)]);
  if (args.warm) for (const f of readdirSync(args.warm).filter((f) => f.endsWith('.osdl')).sort()) packed.push([`/warm/${f}`, readFileSync(join(args.warm, f))]);
  for (const c of args.catalog) {
    const [name, dir] = c.split(/=(.*)/s);
    for (const f of readdirSync(dir, { recursive: true }).map(String).sort()) {
      if (/\.appiconset(\/|$)/.test(f) || !statSync(join(dir, f)).isFile()) continue;
      // Neither the engine nor the painter reads these: a photo in one is not shown, and is not sent.
      if (/\.(heic|heif|pdf|svg)$/i.test(f)) continue;
      packed.push([`/catalogs/${name}.xcassets/${f}`, readFileSync(join(dir, f))]);
    }
  }
  for (const each of args.file) {
    const [path, source] = each.split(/=(.*)/s);
    if (!statSync(source).isDirectory()) { packed.push([path, readFileSync(source)]); continue; }
    for (const f of readdirSync(source, { recursive: true }).map(String).sort()) if (statSync(join(source, f)).isFile()) packed.push([`${path}/${f}`, readFileSync(join(source, f))]);
  }
  const index = {};
  let at = 0;
  for (const [path, bytes] of packed) { index[path] = [at, bytes.length]; at += bytes.length; }
  writeFileSync(join(out, 'files.json'), JSON.stringify(index));
  writeFileSync(join(out, 'files.bin'), Buffer.concat(packed.map(([, b]) => b)));

  const encoded = ['app.wasm', 'canvaskit.wasm', 'files.bin'];
  if (args.kotlin) {
    cpSync(args.kotlin, join(out, 'kotlin'), { recursive: true });
    encoded.push(...readdirSync(join(out, 'kotlin')).filter((f) => f.endsWith('.wasm')).map((f) => `kotlin/${f}`));
  }
  await Promise.all(encoded.map(async (f) => {
    const bytes = readFileSync(join(out, f));
    const br = await promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: Number(args.quality ?? 9), [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
    writeFileSync(join(out, `${f}.br`), br);
    console.log(`stage: ${f} ${(bytes.length / 1e6).toFixed(1)} MB, ${(br.length / 1e6).toFixed(1)} MB sent`);
  }));
  writeFileSync(join(out, 'motu-web.json'), JSON.stringify({ motu: 'native-web-tree/1', renderer: 'index.html?native&bridge&platform=ios', encoded }, null, 2));
}
