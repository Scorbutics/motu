// What a staged app's native libraries become in a browser, told from files: node --test packages/android-browser/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import libraries from '../native-libraries.js';

const app = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-libs-'));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), text); }
  return dir;
};

test('what the APK ships: each with its arm64 build, or none; what is never loaded set aside with why', () => {
  const dir = app({
    'build/native-libraries.txt': 'libandroidx.graphics.path.so\nlibgame.so\nlibold.so\n',
    'build/native-libraries-arm64.txt': '/x/arm64-v8a/libandroidx.graphics.path.so\n/x/arm64-v8a/libgame.so\n',
  });
  const s = libraries.shipped(dir, []);
  assert.deepEqual(s.loaded, [{ name: 'libgame.so', arm64: '/x/arm64-v8a/libgame.so' }, { name: 'libold.so', arm64: null }]);
  assert.deepEqual(s.setAside.map((l) => l.name), ['libandroidx.graphics.path.so']);
  assert.equal(libraries.shipped(app({}), []), null, 'motuClasspath never ran');
});

test("DataStore's library is set aside until a class of the app's makes a multi-process store", () => {
  const dir = app({ 'build/native-libraries.txt': 'libdatastore_shared_counter.so\n', 'one/A.class': 'plain', 'two/B.class': 'x androidx/datastore/core/MultiProcessDataStoreFactory y' });
  assert.equal(libraries.shipped(dir, [join(dir, 'one')]).loaded.length, 0);
  assert.equal(libraries.shipped(dir, [join(dir, 'one'), join(dir, 'two')]).loaded.length, 1);
});

test('translated: on the library path with the JIT on, or with a module; anything else is not run', () => {
  const dir = app({ 'lib/liba.so': '', 'lib/libb.so': '', 'lib/libb.so.wasm': '' });
  const all = [{ name: 'liba.so' }, { name: 'libb.so' }, { name: 'libc.so' }];
  const path = `-Djava.library.path=${join(dir, 'lib')}`;
  assert.deepEqual(libraries.told(all, `-Djit=true ${path} -Dsowasm.jit=on`), { translated: ['liba.so', 'libb.so'], notRun: ['libc.so'] });
  assert.deepEqual(libraries.told(all, path), { translated: ['libb.so'], notRun: ['liba.so', 'libc.so'] });
  assert.deepEqual(libraries.told(all, undefined), { translated: [], notRun: ['liba.so', 'libb.so', 'libc.so'] });
});
