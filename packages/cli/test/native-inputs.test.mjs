// A native render's inputs: what a runtime verdict on a native island depends on beyond the lagoon's
// own imports. The bug these pin: a layout and a renderer both changed, and `check --region` replayed a
// pass proved against the old ones as "inputs unchanged".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { gradleRoot, hubAppId, nativeAppId, nativeSourceFiles } from '../src/lib/native-inputs.mjs';

/** Two Android projects side by side: an app, and a shared renderer it applies from the other's tree. */
function fixture() {
  const base = mkdtempSync(resolve(tmpdir(), 'motu-native-'));
  const files = {
    'shared/settings.gradle.kts': '',
    'shared/motu/android/motu.gradle': 'dependencies {}',
    'shared/motu/android/src/dev/motu/Renderer.kt': 'class Renderer',
    'shared/motu/android/build/tmp/Renderer.class': 'x',
    'shared/app/src/main/Other.kt': 'not applied by the app',
    'app/settings.gradle': "include ':app'",
    'app/local.properties': 'sdk.dir=/home/someone/Android/Sdk',
    'app/gradle.properties': 'android.useAndroidX=true',
    'app/app/build.gradle': "android {}\napply from: '../../shared/motu/android/motu.gradle'",
    'app/app/src/main/AndroidManifest.xml': '<manifest/>',
    'app/app/src/main/java/com/example/Main.java': 'class Main {}',
    'app/app/src/main/res/layout/main.xml': '<LinearLayout/>',
    'app/app/src/main/res/raw/round.json': '{}',
    'app/app/src/main/res/drawable/logo.png': 'png',
    'app/app/build/intermediates/R.txt': 'generated',
    'app/.gradle/cache.bin': 'cache',
    'app/motu/src/islands/site.island.ts': "island('x-site')",
    'app/motu/node_modules/pkg/index.js': '',
    'app/motu/android/run-renderer.sh': 'exec ../../../shared/motu/android/run-renderer.sh',
    'app/motu/roots/lagoon/lagoon.config.json': JSON.stringify({ native: { renderer: '../../android/run-renderer.sh' } }),
  };
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(resolve(base, f)), { recursive: true });
    writeFileSync(resolve(base, f), text);
  }
  return { base, lagoonDir: resolve(base, 'app/motu/roots/lagoon') };
}

test("a native render's inputs: the app's build, its resources, and the renderer it applies from elsewhere", () => {
  const { base, lagoonDir } = fixture();
  const got = nativeSourceFiles(lagoonDir).map((f) => relative(base, f));
  assert.deepEqual(got, [
    'app/app/build.gradle',
    'app/app/src/main/AndroidManifest.xml',
    'app/app/src/main/java/com/example/Main.java',
    'app/app/src/main/res/drawable/logo.png',
    'app/app/src/main/res/layout/main.xml',
    'app/app/src/main/res/raw/round.json',
    'app/gradle.properties',
    'app/motu/android/run-renderer.sh',
    'app/settings.gradle',
    'shared/motu/android/motu.gradle',
    'shared/motu/android/src/dev/motu/Renderer.kt',
  ]);
});

test('build outputs, caches, machine-local files and the lagoon\'s own sources are not native inputs', () => {
  const { base, lagoonDir } = fixture();
  const got = nativeSourceFiles(lagoonDir).map((f) => relative(base, f));
  for (const out of ['app/local.properties', 'app/app/build/intermediates/R.txt', 'app/.gradle/cache.bin',
    'shared/motu/android/build/tmp/Renderer.class', 'app/motu/src/islands/site.island.ts', 'app/motu/node_modules/pkg/index.js',
    'shared/app/src/main/Other.kt']) {
    assert.ok(!got.includes(out), `${out} is not an input of the render`);
  }
});

test('a project with no native renderer has no native inputs', () => {
  const base = mkdtempSync(resolve(tmpdir(), 'motu-native-'));
  writeFileSync(resolve(base, 'lagoon.config.json'), JSON.stringify({ transport: 'mock' }));
  assert.deepEqual(nativeSourceFiles(base), []);
  assert.deepEqual(nativeSourceFiles(resolve(base, 'missing')), []);
});

test('the build root is the nearest folder with a Gradle settings file', () => {
  const { base } = fixture();
  assert.equal(gradleRoot(resolve(base, 'app/motu/android')), resolve(base, 'app'));
  assert.equal(gradleRoot(resolve(base, 'shared/motu/android/src')), resolve(base, 'shared'));
});

test('an iOS renderer: the app\'s Swift package and the local packages its lagoon host links', () => {
  const base = mkdtempSync(resolve(tmpdir(), 'motu-native-ios-'));
  const files = {
    'renderer/Package.swift': '// motu\'s renderer',
    'renderer/Sources/R/Renderer.swift': 'struct R {}',
    'renderer/.build/debug/R.o': 'built',
    'app/Package.swift': '// the app',
    'app/Sources/Kit/List.swift': 'struct List {}',
    'app/Sources/Kit/Resources/sample.json': '{}',
    'app/App/Settle.xcodeproj/project.pbxproj': 'generated',
    'app/motu/ios/run-renderer.sh': '#!/bin/sh',
    'app/motu/ios/project.yml': 'packages:\n  App:\n    path: ../..\n  Motu:\n    path: ../../../renderer\n',
    'app/motu/ios/build/dd/Lagoon.app/Info.plist': 'built',
    'app/motu/roots/lagoon/lagoon.config.json': JSON.stringify({ native: { renderer: '../../ios/run-renderer.sh' } }),
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(resolve(base, rel)), { recursive: true });
    writeFileSync(resolve(base, rel), text);
  }
  const got = nativeSourceFiles(resolve(base, 'app/motu/roots/lagoon')).map((f) => relative(base, f));
  for (const want of ['app/Sources/Kit/List.swift', 'app/Sources/Kit/Resources/sample.json', 'app/motu/ios/project.yml',
    'app/motu/ios/run-renderer.sh', 'renderer/Sources/R/Renderer.swift', 'renderer/Package.swift']) {
    assert.ok(got.includes(want), `${want} missing from ${got.join(', ')}`);
  }
  for (const not of ['renderer/.build/debug/R.o', 'app/App/Settle.xcodeproj/project.pbxproj', 'app/motu/ios/build/dd/Lagoon.app/Info.plist']) {
    assert.ok(!got.includes(not), `${not} is a build output`);
  }
});

// Two apps' renderers answer on one port and one hosted path: the lagoon is built holding to its own
// app, read from the build the declared renderer runs — never restated in motu's config.
test('the app a lagoon holds its renderer to is the application module of the renderer\'s build', () => {
  const { base, lagoonDir } = fixture();
  assert.equal(nativeAppId(lagoonDir), null, 'no application module: nothing to hold it to');
  writeFileSync(resolve(base, 'app/app/build.gradle'), "plugins {\n  id 'com.android.application'\n}\nandroid {\n  namespace 'com.example.ns'\n  defaultConfig { applicationId 'com.example.inspect' }\n}");
  assert.equal(nativeAppId(lagoonDir), 'com.example.inspect');
  writeFileSync(resolve(base, 'app/app/build.gradle'), "plugins { id 'com.android.application' }\nandroid { namespace 'com.example.ns' }");
  assert.equal(nativeAppId(lagoonDir), 'com.example.ns', 'no applicationId: the namespace is the package');
  mkdirSync(resolve(base, 'app/lib'), { recursive: true });
  writeFileSync(resolve(base, 'app/lib/build.gradle.kts'), 'plugins { id("com.android.library") }\nandroid { namespace = "com.example.lib" }');
  assert.equal(nativeAppId(lagoonDir), 'com.example.ns', 'a library module is not the app');
  mkdirSync(resolve(base, 'app/wear'), { recursive: true });
  writeFileSync(resolve(base, 'app/wear/build.gradle.kts'), 'plugins { id("com.android.application") }\nandroid { defaultConfig { applicationId = "com.example.wear" } }');
  assert.equal(nativeAppId(lagoonDir), null, 'two apps: which one the renderer runs is not knowable here');
});

test("the debug build's suffix is part of the app a renderer answers as; another build type's is not", () => {
  const { base, lagoonDir } = fixture();
  const app = (types) => writeFileSync(resolve(base, 'app/app/build.gradle'),
    `plugins { alias(libs.plugins.android.application) }\nandroid { defaultConfig { applicationId = "com.example.app" }\n buildTypes {\n${types}\n} }`);
  app('  debug {\n isMinifyEnabled = false\n applicationIdSuffix = ".debug"\n }\n release { }');
  assert.equal(nativeAppId(lagoonDir), 'com.example.app.debug');
  app("  getByName('debug') { applicationIdSuffix '.dev' }");
  assert.equal(nativeAppId(lagoonDir), 'com.example.app.dev');
  app('  debug { }\n create("autotest") { initWith(getByName("release")); applicationIdSuffix = ".auto" }');
  assert.equal(nativeAppId(lagoonDir), 'com.example.app');
});

test('an app beside its motu project is found where native.gradle says, never in a build above', () => {
  const { base } = fixture();
  const put = (f, text) => { mkdirSync(dirname(resolve(base, f)), { recursive: true }); writeFileSync(resolve(base, f), text); };
  put('app/example/motu/android/run-renderer.sh', '');
  put('app/example/motu/android/app/Providers.kt', 'fun MotuProviders() {}');
  put('app/example/motu/roots/lagoon/lagoon.config.json', JSON.stringify({ native: { renderer: '../../android/run-renderer.sh', gradle: '../../../upstream' } }));
  const lagoonDir = resolve(base, 'app/example/motu/roots/lagoon');
  assert.equal(nativeAppId(lagoonDir), null, 'not fetched yet');
  put('app/example/upstream/settings.gradle.kts', '');
  put('app/example/upstream/shared/src/commonMain/kotlin/Wish.kt', 'class Wish');
  put('app/example/upstream/app/build.gradle.kts', 'plugins { id("com.android.application") }\nandroid { defaultConfig { applicationId = "com.example.wish" } }');
  assert.equal(nativeAppId(lagoonDir), 'com.example.wish');
  const got = nativeSourceFiles(lagoonDir).map((f) => relative(base, f));
  assert.ok(got.includes('app/example/upstream/shared/src/commonMain/kotlin/Wish.kt'), got.join('\n'));
  assert.ok(got.includes('app/example/motu/android/app/Providers.kt'), got.join('\n'));
  assert.ok(!got.includes('app/app/src/main/java/com/example/Main.java'), got.join('\n'));
});

test("the renderer an app takes through its motu project's node_modules is part of the key, with its native layer", () => {
  const base = mkdtempSync(resolve(tmpdir(), 'motu-native-link-'));
  const files = {
    'pkgs/android/motu.gradle': 'dependencies {}',
    'pkgs/android/renderer/dev/motu/android/Renderer.kt': 'class Renderer',
    'pkgs/android/ndk/window.c': 'int x;',
    'app/settings.gradle': "include ':app'",
    'app/app/build.gradle': "android {}\napply from: '../motu/node_modules/@motujs/android/motu.gradle'",
    'app/motu/android/run-renderer.sh': 'exec ../node_modules/@motujs/android/run-renderer.sh',
    'app/motu/roots/lagoon/lagoon.config.json': JSON.stringify({ native: { renderer: '../../android/run-renderer.sh' } }),
  };
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(resolve(base, f)), { recursive: true });
    writeFileSync(resolve(base, f), text);
  }
  mkdirSync(resolve(base, 'app/motu/node_modules/@motujs'), { recursive: true });
  symlinkSync(resolve(base, 'pkgs/android'), resolve(base, 'app/motu/node_modules/@motujs/android'), 'dir');
  const got = nativeSourceFiles(resolve(base, 'app/motu/roots/lagoon')).map((f) => relative(realpathSync(base), realpathSync(f)));
  assert.ok(got.includes('pkgs/android/renderer/dev/motu/android/Renderer.kt'), got.join('\n'));
  assert.ok(got.includes('pkgs/android/ndk/window.c'), got.join('\n'));
});

test('an app with no Android build is known to a hub by its slug, else its folder', () => {
  const { base, lagoonDir } = fixture();
  const config = resolve(base, 'app/motu/motu.config.json');
  writeFileSync(config, JSON.stringify({ publishAs: { slug: 'my-ios-app' } }));
  assert.equal(nativeAppId(lagoonDir), null);
  assert.equal(hubAppId(lagoonDir), 'my-ios-app');
  writeFileSync(config, '{}');
  assert.equal(hubAppId(lagoonDir), 'motu');
});
