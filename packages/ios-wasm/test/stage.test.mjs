// What `stage.mjs --bundle` packs of an app: its files under its own name, its fonts apart, and not what no
// app shows. Needs fonttools and a font to cut (MOTU_INTER); skipped without.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test("an app's bundle is packed under its name", { skip: !process.env.MOTU_INTER && 'MOTU_INTER is not set' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-stage-'));
  try {
    const put = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
    put('app.wasm', 'module');
    put('App/Info.plist', 'the plist');
    put('App/Own.ttf', 'its font');
    put('App/Assets.xcassets/Dog.imageset/dog.png', 'a dog');
    put('App/Assets.xcassets/AppIcon.appiconset/icon.png', 'an icon');
    put('App/Preview Assets.xcassets/Contents.json', '{}');
    put('App/Assets.xcassets/Dog.imageset/dog.heic', 'not read');
    execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '..', 'stage.mjs'), '--module', join(dir, 'app.wasm'),
      '--font', process.env.MOTU_INTER, '--out', join(dir, 'out'), '--optimize', 'no', '--quality', '1', '--bundle', `Mine=${join(dir, 'App')}`]);
    const { files: index } = JSON.parse(readFileSync(join(dir, 'out', 'files.json'), 'utf8')), all = readFileSync(join(dir, 'out', 'files.bin'));
    const its = Object.entries(index).filter(([p]) => /^\/(bundles|app-fonts)\//.test(p)).map(([p, [at, n]]) => [p, all.toString('utf8', at, at + n)]);
    assert.deepEqual(Object.fromEntries(its), {
      '/bundles/Mine/Info.plist': 'the plist',
      '/bundles/Mine/Assets.xcassets/Dog.imageset/dog.png': 'a dog',
      '/app-fonts/Mine/Own.ttf': 'its font',
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--apart keeps what is one app\'s in its own pack', { skip: !process.env.MOTU_INTER && 'MOTU_INTER is not set' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-stage-'));
  try {
    const put = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
    put('app.wasm', 'module');
    put('A/Info.plist', 'the plist of A');
    put('B/Dog.imageset/dog.png', 'a dog of B');
    put('Fonts/Own.ttf', 'a font of B');
    put('Warm/B.App-00.osdl', 'a frame of B');
    execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '..', 'stage.mjs'), '--module', join(dir, 'app.wasm'),
      '--font', process.env.MOTU_INTER, '--out', join(dir, 'out'), '--optimize', 'no', '--quality', '1', '--apart', 'yes',
      '--bundle', `A=${join(dir, 'A')}`, '--catalog', `B=${join(dir, 'B')}`, '--fonts', `B=${join(dir, 'Fonts')}`, '--warm', join(dir, 'Warm')]);
    const { files, apps } = JSON.parse(readFileSync(join(dir, 'out', 'files.json'), 'utf8'));
    const its = Object.fromEntries(Object.entries(apps).map(([name, index]) => {
      const all = readFileSync(join(dir, 'out', `${name}.bin`));
      return [name, Object.fromEntries(Object.entries(index).map(([p, [at, n]]) => [p, all.toString('utf8', at, at + n)]))];
    }));
    assert.deepEqual(its, {
      A: { '/bundles/A/Info.plist': 'the plist of A' },
      B: { '/app-fonts/B/Own.ttf': 'a font of B', '/catalogs/B.xcassets/Dog.imageset/dog.png': 'a dog of B', '/warm/B.App-00.osdl': 'a frame of B' },
    });
    assert.ok(Object.keys(files).every((p) => p.startsWith('/fonts/')));
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'out', 'motu-web.json'), 'utf8')).encoded.sort(), ['A.bin', 'B.bin', 'app.wasm', 'canvaskit.wasm', 'files.bin']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--model brings the model, and ONNX Runtime to run it', { skip: !process.env.MOTU_INTER && 'MOTU_INTER is not set' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-stage-'));
  const stage = (...more) => execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '..', 'stage.mjs'), '--module', join(dir, 'app.wasm'),
    '--font', process.env.MOTU_INTER, '--out', join(dir, 'out'), '--optimize', 'no', '--quality', '1', ...more], { stdio: 'pipe' });
  try {
    for (const f of ['app.wasm', 'seen.onnx', 'ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) writeFileSync(join(dir, f), f);
    assert.throws(() => stage('--model', `seen=${join(dir, 'seen.onnx')}`), /--onnxruntime/);
    stage('--model', `seen=${join(dir, 'seen.onnx')}`, '--onnxruntime', dir);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'out', 'files.json'), 'utf8')).models, ['seen']);
    assert.equal(readFileSync(join(dir, 'out', 'models', 'seen.onnx'), 'utf8'), 'seen.onnx');
    assert.ok(readFileSync(join(dir, 'out', 'model-worker.js'), 'utf8').includes("'./onnxruntime/ort.wasm.min.mjs'"));
    const { encoded } = JSON.parse(readFileSync(join(dir, 'out', 'motu-web.json'), 'utf8'));
    assert.ok(encoded.includes('models/seen.onnx') && encoded.includes('onnxruntime/ort-wasm-simd-threaded.wasm'));
    stage();
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'out', 'files.json'), 'utf8')).models, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
