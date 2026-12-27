// node --test swift/linux-renderer/objc-free.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripped } from './objc-free.mjs';

// null: nothing to rewrite.
const flat = (t) => (stripped(t) ?? t).replace(/\s+/g, ' ').trim();

// Swift 6.3 on Linux releases the error twice when a catch binds it `as NSError`: the app crashes.
test('a catch that binds an NSError binds the error, then casts it', () => {
  assert.equal(flat('do { try f() } catch let error as NSError{ print(error) }'),
    'do { try f() } catch let motuCaught { let error = motuCaught as NSError; _ = error; print(error) }');
  assert.match(flat('} catch (let e as NSError) {'), /catch let motuCaught \{ let e = motuCaught as NSError;/);
});

test('its where clause reads the error it bound', () => {
  const out = flat('} catch let e as NSError where e.code == 3 {');
  assert.match(out, /where /);
  assert.doesNotMatch(out, /catch let e as NSError/);
});

test('a catch of any other type is left alone', () => {
  assert.equal(flat('} catch let e as MyError {'), '} catch let e as MyError {');
});

test("a scene's delegate is given with how to make it", () => {
  assert.equal(flat('config.delegateClass = SceneDelegate.self'), 'config.motuDelegate = (SceneDelegate.self, { SceneDelegate() })');
});

test("a C function that takes Objective-C's objects is a Swift function's type", () => {
  assert.equal(flat('typealias Method = @convention(c) (NSObject, Selector, NSString?) -> ()'), 'typealias Method = (NSObject, Selector, NSString?) -> ()');
  assert.equal(flat('let f: @convention(c) (Int32) -> Void = g'), 'let f: @convention(c) (Int32) -> Void = g');
});

test('a selector in a class is given with its method', () => {
  assert.equal(flat('class A: NSObject { func f() { g(#selector(tick)); h(#selector(B.changed(_:))) } }'), 'class A: NSObject { func f() { g(Selector("tick", A.tick)); h(Selector("changed(_:)", B.changed(_:))) } }');
  assert.equal(flat('extension A.C { func f() { if x { g(#selector(self.tick)) } } }'), 'extension A.C { func f() { if x { g(Selector("tick", A.C.tick)) } } }');
});

test("a framework's method, and one no class is around, is a name", () => {
  assert.equal(flat('class A { let s = #selector(UIResponder.resignFirstResponder) }'), 'class A { let s = Selector("resignFirstResponder") }');
  assert.equal(flat('struct A { let s = #selector(tick) }'), 'struct A { let s = Selector("tick") }');
  assert.equal(flat('class A { } let s = #selector(tick)'), 'class A { } let s = Selector("tick")');
});
