// A native island's component is the app's own Kotlin function; a native region is composed by an
// Activity calling its root. Both are read from the app's source — these pin that reading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kotlinParams, nativeRegionIntegration, readNativeElement } from '../src/lib/native-island.mjs';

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
