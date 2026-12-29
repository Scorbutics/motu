// An app's name and icon, read from its own files (lib/native-identity.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { iosIdentity, nativeIdentity, readXml } from '../src/lib/native-identity.mjs';

const PNG = Buffer.from('iVBORw0KGgo=', 'base64');
function project(t, files, native = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'motu-identity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = {
    'settings.gradle': '', 'app/build.gradle': "plugins { id 'com.android.application' }", 'motu/android/run-renderer.sh': '',
    'motu/lagoon/lagoon.config.json': JSON.stringify({ native: { renderer: '../android/run-renderer.sh', ...native } }), ...files,
  };
  for (const [f, text] of Object.entries(all)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); }
  return join(dir, 'motu/lagoon');
}
const R = 'app/src/main/res/';
const manifest = (attrs) => ({ 'app/src/main/AndroidManifest.xml': `<?xml version="1.0"?>\n<!-- <application android:label="no"/> -->\n<manifest xmlns:android="x">\n<application\n ${attrs}><activity android:name=".A"/></application></manifest>` });
const svg = (uri) => { assert.match(uri ?? '', /^data:image\/svg\+xml;base64,/); return Buffer.from(uri.split(',')[1], 'base64').toString(); };

test('the label through its string resource, with its entities and escapes', (t) => {
  const lagoon = project(t, { ...manifest('android:label="@string/app_name"'), [`${R}values/strings.xml`]: '<resources><string name="app_name">Rod &amp; Don\\\'t</string></resources>' });
  assert.deepEqual(nativeIdentity(lagoon), { name: "Rod & Don't" });
});

test('a label the build fills in, and the system\'s own icon, are not the app\'s', (t) => {
  assert.deepEqual(nativeIdentity(project(t, manifest('android:label="${appName}" android:icon="@android:drawable/sym_def_app_icon"'))), {});
});

test('an adaptive icon is drawn from its layers, cropped as a launcher crops it', (t) => {
  const lagoon = project(t, {
    ...manifest('android:label="A" android:icon="@mipmap/ic_launcher"'),
    [`${R}mipmap-anydpi-v26/ic_launcher.xml`]: '<adaptive-icon><background android:drawable="@color/brand"/><foreground android:drawable="@drawable/fg"/></adaptive-icon>',
    [`${R}mipmap-hdpi/ic_launcher.png`]: PNG,
    [`${R}values/colors.xml`]: '<resources><color name="brand">#80FF0000</color></resources>',
    [`${R}drawable/fg.xml`]: '<vector android:viewportWidth="24" android:viewportHeight="24"><group android:translateX="2" android:scaleX="0.5" android:scaleY="0.5"><path android:pathData="M0 0h4z" android:fillColor="#FFF" android:fillType="evenOdd"/></group></vector>',
  });
  const s = svg(nativeIdentity(lagoon).icon);
  assert.match(s, /viewBox="18 18 72 72"/);
  assert.match(s, /fill="#FF0000" fill-opacity="0\.50/);
  assert.match(s, /viewBox="0 0 24 24"/);
  assert.match(s, /translate\(2 0\) rotate\(0\) scale\(0\.5 0\.5\)/);
  assert.match(s, /<path d="M0 0h4z" fill="#FFFFFF" fill-rule="evenodd"\/>/);
});

test('what cannot be drawn exactly falls back to the densest raster, or to no icon', (t) => {
  const files = {
    ...manifest('android:label="A" android:icon="@mipmap/ic_launcher"'),
    [`${R}mipmap-anydpi-v26/ic_launcher.xml`]: '<adaptive-icon><background android:drawable="@drawable/bg"/><foreground android:drawable="@drawable/bg"/></adaptive-icon>',
    [`${R}drawable/bg.xml`]: '<vector android:viewportWidth="1" android:viewportHeight="1"><path android:pathData="M0 0z"><aapt:attr name="android:fillColor"><gradient/></aapt:attr></path></vector>',
  };
  assert.deepEqual(nativeIdentity(project(t, files)), { name: 'A' });
  const both = nativeIdentity(project(t, { ...files, [`${R}mipmap-mdpi/ic_launcher.png`]: 'small', [`${R}mipmap-xxhdpi/ic_launcher.webp`]: 'big', [`${R}mipmap-night-xxxhdpi/ic_launcher.png`]: 'night' }));
  assert.equal(both.icon, `data:image/webp;base64,${Buffer.from('big').toString('base64')}`);
});

test('lagoon.config.json wins, names several apps, and refuses an icon that is not there', (t) => {
  const files = { ...manifest('android:label="From the app"'), 'motu/lagoon/own.png': PNG };
  const lagoon = project(t, files, { name: 'Mine', icon: 'own.png', apps: { 'Game2048.Game': { name: '2048' } } });
  assert.deepEqual(nativeIdentity(lagoon), { name: 'Mine', icon: `data:image/png;base64,${PNG.toString('base64')}`, apps: { 'Game2048.Game': { name: '2048' } } });
  assert.throws(() => nativeIdentity(project(t, files, { icon: 'gone.png' })), /native\.icon: gone\.png is not there/);
});

test('a lagoon with no native app has no identity', (t) => {
  const lagoon = project(t, {});
  writeFileSync(join(lagoon, 'lagoon.config.json'), '{}');
  assert.deepEqual(nativeIdentity(lagoon), {});
});

test('iOS: the one app icon, the smallest that is sharp, and the display name; two apps have neither', (t) => {
  const set = (dir) => ({
    [`${dir}/Contents.json`]: JSON.stringify({ images: [
      { filename: 'big.png', size: '1024x1024', idiom: 'universal' }, { filename: 'x3.png', size: '60x60', scale: '3x', idiom: 'iphone' },
      { filename: 'x2.png', size: '60x60', scale: '2x', idiom: 'iphone' }, { filename: 'dark.png', size: '60x60', scale: '3x', appearances: [{}] }] }),
    [`${dir}/x3.png`]: 'x3', [`${dir}/x2.png`]: 'x2', [`${dir}/big.png`]: 'big', [`${dir}/dark.png`]: 'dark',
  });
  const root = dirname(dirname(project(t, { ...set('App/Assets.xcassets/AppIcon.appiconset'), 'App/Info.plist': '<key>CFBundleDisplayName</key>\n<string>Dunes &amp; Co</string>' })));
  assert.deepEqual(iosIdentity(root), { name: 'Dunes & Co', icon: `data:image/png;base64,${Buffer.from('x3').toString('base64')}` });
  const two = dirname(dirname(project(t, { ...set('A/AppIcon.appiconset'), ...set('B/AppIcon.appiconset') })));
  assert.deepEqual(iosIdentity(two), {});
});

test('the reader keeps nesting and closes what closes itself', () => {
  const x = readXml('<a><b c="1>2"/><d>t<e/></d></a>').children[0];
  assert.deepEqual(x.children.map((c) => c.tag), ['b', 'd']);
  assert.equal(x.children[0].attrs.c, '1>2');
  assert.equal(x.children[1].children[0].tag, 'e');
});

test("Android: a name the Gradle file makes (`resValue`), the release build's", (t) => {
  const files = {
    ...manifest('android:label="@string/shown_name"'),
    [`${R}values/s.xml`]: '<resources><string name="app_name">Dunes</string><string name="dev_name">DEV Dunes</string></resources>',
  };
  const module = R.replace(/src\/.*/, '');
  const gradle = (body) => nativeIdentity(project(t, { ...files, [`${module}build.gradle.kts`]: body })).name;
  const says = (ref) => `resValue("string", "shown_name", "${ref}")`;
  assert.equal(gradle(`plugins { id("com.android.application") }\nandroid { buildTypes { debug { ${says('@string/dev_name')} }\n release { x { }\n ${says('@string/app_name')} } } }`), 'Dunes');
  assert.equal(gradle(`plugins { id("com.android.application") }\nandroid { defaultConfig { ${says('Only')} } }`), 'Only');
  assert.equal(gradle('plugins { id("com.android.application") }'), undefined);
});

test('the colour of the app\'s theme, through its own parents; a template\'s is nobody\'s choice', (t) => {
  const theme = (primary) => ({ ...manifest('android:label="Roof" android:theme="@style/App.Main"'),
    [`${R}values/colors.xml`]: `<resources><color name="brand">${primary}</color></resources>`,
    [`${R}values/styles.xml`]: '<resources><style name="App" parent="Theme.AppCompat"><item name="colorPrimary">@color/brand</item></style><style name="App.Main"><item name="android:windowNoTitle">true</item></style></resources>' });
  assert.deepEqual(nativeIdentity(project(t, theme('#1B5E20'))), { name: 'Roof', color: '#1b5e20' });
  assert.deepEqual(nativeIdentity(project(t, theme('#6200EE'))), { name: 'Roof' });
  assert.deepEqual(nativeIdentity(project(t, theme('?attr/other'))), { name: 'Roof' });
});
