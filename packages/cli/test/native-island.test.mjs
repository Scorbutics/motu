// A native island's component is the app's own Kotlin function; a native region is composed by an
// Activity calling its root. Both are read from the app's source — these pin that reading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isClassTarget, javaClassApi, kotlinParams, nativeRegionIntegration, readNativeElement } from '../src/lib/native-island.mjs';

const ISLAND = `export const element = nativeElement({
  tag: 'x-counter-controls',
  platform: 'android',
  target: 'dev.example.hello.CounterControlsKt.CounterControls',
  contract: {
    input: [{ name: 'count', default: 0 }, 'step'],
    output: { onIncrement: 'increment' },
  },
});
`;

test('a nativeElement declaration reads its target, inputs and outputs', () => {
  const n = readNativeElement(ISLAND);
  assert.equal(n.target, 'dev.example.hello.CounterControlsKt.CounterControls');
  assert.deepEqual(n.inputs, ['count', 'step']);
  assert.deepEqual(n.outputs, ['onIncrement']);
  assert.equal(readNativeElement("island('x-a', A)"), null);
});

test('an input whose default is a list still reads as one input', () => {
  const n = readNativeElement(`nativeElement({ target: 'a.BKt.B', contract: {\n    input: [{ name: 'totals', default: [] }],\n    output: {},\n  } })\n`);
  assert.deepEqual(n.inputs, ['totals']);
});

test('Kotlin parameters: names, defaults, and which are callbacks', () => {
  const p = kotlinParams(`@Composable\nfun CounterControls(count: Int, step: Int = 1, label: String? = null, onIncrement: (Int) -> Unit) {}`, 'CounterControls');
  assert.deepEqual(p.map((x) => [x.name, x.hasDefault, x.lambda]), [
    ['count', false, false], ['step', true, false], ['label', true, false], ['onIncrement', false, true],
  ]);
  assert.equal(kotlinParams('fun Other() {}', 'CounterControls'), null);
});

function app(activity) {
  const base = mkdtempSync(join(tmpdir(), 'motu-native-'));
  const dir = join(base, 'app/src/main/kotlin/dev/example/hello');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'MainActivity.kt'), activity);
  return base;
}
const ARCH = `root: nativeRoot({ platform: 'android', target: 'dev.example.hello.CounterScreenKt.CounterScreen' }),
    slots: { controls: 'controls', summary: 'summary' },`;
const ISLANDS = [
  { slot: 'controls', element: 'x-counter-controls', writes: { increment: 'count' } },
  { slot: 'summary', element: 'x-count-summary' },
];
const TARGETS = new Map([
  ['x-counter-controls', { target: 'a.CounterControlsKt.CounterControls', outputs: [{ callback: 'onIncrement', event: 'increment' }] }],
  ['x-count-summary', { target: 'a.CountSummaryKt.CountSummary', outputs: [] }],
]);

test('an Activity that calls the root and fills every place integrates', () => {
  const base = app(`setContent { CounterScreen(
    controls = { CounterControls(count = count, onIncrement = { count = it }) },
    summary = { CountSummary(count = count) },
  ) }`);
  const f = nativeRegionIntegration(ARCH, ISLANDS, TARGETS, base);
  assert.deepEqual(f.filter((x) => x.level !== 'ok'), []);
  assert.equal(f.filter((x) => x.check === 'placed').length, 2);
});

test('a place left empty, the wrong island, or a dropped callback each fail', () => {
  const base = app(`setContent { CounterScreen(
    controls = { CounterControls(count = count) },
  ) }`);
  const errors = nativeRegionIntegration(ARCH, ISLANDS, TARGETS, base).filter((x) => x.level === 'error');
  assert.deepEqual(errors.map((e) => e.check).sort(), ['placed', 'read']);
  const wrong = app(`CounterScreen(controls = { Text("x") }, summary = { CountSummary(count) })`);
  assert.match(nativeRegionIntegration(ARCH, ISLANDS, TARGETS, wrong).find((x) => x.level === 'error').msg, /does not call CounterControls/);
});

test('no Activity calling the root is "never composed"; a JS region is not answered here', () => {
  const base = app('class MainActivity');
  assert.match(nativeRegionIntegration(ARCH, ISLANDS, TARGETS, base)[0].msg, /no Activity composes it/);
  assert.equal(nativeRegionIntegration("root: AuthLayout,", ISLANDS, TARGETS, base), null);
});

// ── A VIEWS app: Java Fragments in an XML layout ────────────────────────────────────────────────────────

const CHECK_IN = `package com.example.inspect;
public class CheckInFragment extends Fragment {
    /** Told when the inspector taps Check in. */
    public interface OnCheckInListener {
        void onCheckIn();
    }
    public static CheckInFragment newInstance(String siteId, int radius) { return new CheckInFragment(); }
    public static CheckInFragment newInstance() { return new CheckInFragment(); }
    public void setOnCheckInListener(OnCheckInListener listener) {}
    public void setStatus(CharSequence text, boolean warning) {}
    public void setCheckedIn(boolean checkedIn) {}
    // public void setCommented(boolean b) {}
    private void setHidden(boolean b) {}
}`;

test('a class target is a View or a Fragment; a facade target is a function', () => {
  assert.equal(isClassTarget('com.example.inspect.TiltFragment'), true);
  assert.equal(isClassTarget('dev.example.hello.SettlePlanKt.SettlePlan'), false);
});

test("a Java Fragment's API: the factory's parameters and setters in, its listeners' methods out", () => {
  const api = javaClassApi(CHECK_IN, 'CheckInFragment');
  assert.deepEqual(api.inputs, ['siteId', 'radius', 'status', 'checkedIn']);
  assert.deepEqual(api.outputs, ['onCheckIn']);
  assert.deepEqual(api.listeners.map((l) => l.setter), ['setOnCheckInListener']);
  // A listener declared in another file of the app is still a listener, not an input.
  const elsewhere = javaClassApi('class Photos { public void setOnTakeListener(OnTake l) {} }', 'Photos', ['interface OnTake { void onTake(Uri at); }']);
  assert.deepEqual([elsewhere.inputs, elsewhere.outputs], [[], ['onTake']]);
  assert.equal(javaClassApi('class Other {}', 'CheckInFragment'), null);
});

function viewsApp(activity) {
  const base = mkdtempSync(join(tmpdir(), 'motu-views-'));
  const dir = join(base, 'app/src/main/java/com/example/inspect');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'InspectionActivity.java'), activity);
  writeFileSync(join(dir, 'CheckInFragment.java'), CHECK_IN);
  return base;
}
const LAYOUT_ARCH = `root: nativeRoot({ platform: 'android', target: 'com.example.inspect:layout/activity_inspection' }),
    slots: { check_in: 'checkin', tilt: 'tilt' },`;
const LAYOUT_ISLANDS = [
  { slot: 'checkin', element: 'x-check-in', writes: { 'check-in': 'checkedIn' } },
  { slot: 'tilt', element: 'x-tilt' },
];
const LAYOUT_TARGETS = new Map([
  ['x-check-in', { target: 'com.example.inspect.CheckInFragment', outputs: [{ callback: 'onCheckIn', event: 'check-in' }] }],
  ['x-tilt', { target: 'com.example.inspect.TiltFragment', outputs: [] }],
]);

test('an Activity that sets the layout and adds each Fragment to its place integrates', () => {
  const base = viewsApp(`setContentView(R.layout.activity_inspection);
    getSupportFragmentManager().beginTransaction()
        .add(R.id.check_in, new CheckInFragment(), "check_in")
        .replace(R.id.tilt, TiltFragment.newInstance(site.expectedTilt))
        .commitNow();
    ((CheckInFragment) fragment).setOnCheckInListener(this);`);
  const f = nativeRegionIntegration(LAYOUT_ARCH, LAYOUT_ISLANDS, LAYOUT_TARGETS, base);
  assert.deepEqual(f.filter((x) => x.level !== 'ok'), []);
  assert.equal(f.filter((x) => x.check === 'placed').length, 2);
});

test('a place never filled, the wrong Fragment, a listener never set, or no layout each fail', () => {
  const base = viewsApp(`setContentView(R.layout.activity_inspection);
    // .add(R.id.tilt, TiltFragment.newInstance(30))
    manager.beginTransaction().add(R.id.check_in, new PhotosFragment()).commit();`);
  const errors = nativeRegionIntegration(LAYOUT_ARCH, LAYOUT_ISLANDS, LAYOUT_TARGETS, base).filter((x) => x.level === 'error');
  assert.deepEqual(errors.map((e) => e.msg.replace(/ —.*/, '')).sort(), [
    'R.id.check_in is filled with something other than CheckInFragment',
    'R.id.tilt is never filled',
  ]);
  const unread = viewsApp('setContentView(R.layout.activity_inspection); t.add(R.id.check_in, new CheckInFragment()); t.add(R.id.tilt, new TiltFragment());');
  assert.match(nativeRegionIntegration(LAYOUT_ARCH, LAYOUT_ISLANDS, LAYOUT_TARGETS, unread).find((x) => x.level === 'error').msg, /never handed a OnCheckInListener/);
  const none = viewsApp('setContentView(R.layout.activity_sites);');
  assert.match(nativeRegionIntegration(LAYOUT_ARCH, LAYOUT_ISLANDS, LAYOUT_TARGETS, none)[0].msg, /no setContentView\(R.layout.activity_inspection\)/);
});
