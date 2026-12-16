// An iOS native island read from the app's Swift: the parameters a caller passes (explicit or
// memberwise initializer), and the region's root composed with each island in its place. These pin the
// Swift rules a regex reading gets wrong first: trailing closures, unlabelled parameters, property
// wrappers, and brackets inside strings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { swiftRegionIntegration, swiftViewParams } from '../src/lib/native-swift.mjs';

test('the explicit initializer, labels, defaults and closures', () => {
  const p = swiftViewParams(`
    public struct SettlePlan: View {
      var label = "a (b"   // a bracket in a string is not one
      public init(members: [Member] = [], _ title: String, onSettle: @escaping (Transfer) -> Void, onShare: @escaping () -> Void) {}
      public var body: some View { Text("x") }
    }`, 'SettlePlan');
  assert.deepEqual(p.map((x) => [x.name, x.label, x.hasDefault, x.lambda]), [
    ['members', 'members', true, false],
    ['title', null, false, false],
    ['onSettle', 'onSettle', false, true],
    ['onShare', 'onShare', false, true],
  ]);
});

test('the memberwise initializer leaves out state, constants, statics and computed properties', () => {
  const p = swiftViewParams(`
    struct Counter: View {
      var count: Int
      var label: String = "Add"
      let unit = "items"
      @State private var pressed = false
      static var shared = 1
      var doubled: Int { count * 2 }
      var onIncrement: ((Int) -> Void)? = nil
      var body: some View { Text("x") }
    }`, 'Counter');
  assert.deepEqual(p.map((x) => x.name), ['count', 'label', 'onIncrement']);
  assert.equal(p[2].lambda, true);
});

test('a root: its closures returning its own generic parameters are places', () => {
  const p = swiftViewParams(`
    public struct Screen<Picker: View, List: View>: View {
      public init(title: String = "T", @ViewBuilder picker: @escaping () -> Picker, @ViewBuilder list: @escaping () -> List) {}
      public var body: some View { EmptyView() }
    }`, 'Screen');
  assert.deepEqual(p.map((x) => [x.name, x.place]), [['title', false], ['picker', true], ['list', true]]);
});

test('an app: started with init(), no parameters', () => {
  const p = swiftViewParams(`
    public struct Game: App {
      @State private var game = GameState()
      public init() {}
      public var body: some Scene { WindowGroup { GameView().environment(game) } }
    }`, 'Game');
  assert.deepEqual(p, []);
});

test('not a view, or absent: null', () => {
  assert.equal(swiftViewParams('struct Model { var x: Int }', 'Model'), null);
  assert.equal(swiftViewParams('struct A: View { var body: some View { EmptyView() } }', 'B'), null);
});

/** An app with a root, three islands, and a host composing them as [hostBody] says. */
function app(hostBody) {
  const base = mkdtempSync(resolve(tmpdir(), 'motu-swift-'));
  const files = {
    'Sources/Kit/Screen.swift': `
      public struct Screen<P: View, L: View, Q: View>: View {
        public init(title: String = "T", @ViewBuilder picker: @escaping () -> P, @ViewBuilder list: @escaping () -> L, @ViewBuilder plan: @escaping () -> Q) {}
        public var body: some View { EmptyView() }
      }`,
    'Sources/Kit/Picker.swift': 'struct Picker: View { var me: String? = nil\n var onPick: (String?) -> Void\n var body: some View { EmptyView() } }',
    'Sources/Kit/Host.swift': `struct Host: View {\n @State var me: String? = nil\n var body: some View {\n ${hostBody}\n }\n}`,
    'motu/ios/Generated/Registry.generated.swift': 'Screen(picker: { Other() })', // motu's own folder is not the app
  };
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(resolve(base, rel)), { recursive: true });
    writeFileSync(resolve(base, rel), text);
  }
  return base;
}

const archipelago = `root: nativeRoot({ platform: 'ios', target: 'Kit.Screen' }),
  slots: { picker: 'picker', list: 'list' },`;
const islands = [
  { slot: 'picker', element: 'x-picker', writes: { pick: 'me' } },
  { slot: 'list', element: 'x-list' },
];
const targets = new Map([
  ['x-picker', { target: 'Kit.Picker', outputs: [{ callback: 'onPick', event: 'pick' }] }],
  ['x-list', { target: 'Kit.List', outputs: [] }],
]);
const verdict = (hostBody) =>
  swiftRegionIntegration('Kit.Screen', archipelago, islands, targets, app(hostBody)).map((f) => `${f.level} ${f.check}: ${f.msg}`);

test('trailing closures fill places in order; a labelled one by its label', () => {
  const v = verdict('Screen(title: "x") { Picker(me: me, onPick: { me = $0 }) } list: { List() } plan: { Text("") }');
  assert.ok(v.every((l) => l.startsWith('ok')), v.join('\n'));
  assert.equal(v.filter((l) => l.startsWith('ok placed')).length, 2);
});

test("an island's output handed as its own trailing closure is read", () => {
  const v = verdict('Screen { Picker(me: me) { me = $0 } } list: { List() } plan: { EmptyView() }');
  assert.ok(v.every((l) => l.startsWith('ok')), v.join('\n'));
});

test('an output the host never hands is reported, and so is a place showing another view', () => {
  const v = verdict('Screen(picker: { Picker(me: me) }, list: { Text("not the list") }, plan: { EmptyView() })');
  assert.ok(v.some((l) => l.startsWith("error read: 'picker': Picker is not handed `onPick`")), v.join('\n'));
  assert.ok(v.some((l) => l.startsWith("error placed: Screen's place 'list' does not show List(…)")), v.join('\n'));
});

test('a root nobody calls is not composed', () => {
  const v = verdict('Text("no screen here")');
  assert.deepEqual(v.map((l) => l.split(':')[0]), ['error composed']);
});
