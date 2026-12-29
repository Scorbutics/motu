// node --test swift/linux-renderer/availability.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { asOf } from './availability.mjs';

const flat = (s) => s.replace(/\s+/g, ' ').trim();
const reads = (name, from, to) => test(name, () => {
  const out = asOf(from) ?? from;
  assert.equal(flat(out), flat(to));
  assert.equal(out.split('\n').length, from.split('\n').length, 'every line stays');
});

reads('a branch for a later iOS is not taken', 'VStack {\n if #available(iOS 26.0, *) {\n  a.glassEffect()\n } else {\n  a.background(.thin)\n }\n b\n}', 'VStack { a.background(.thin) b }');
reads('what the oracle has stays', 'if #available(iOS 18.0, macOS 26, *) { a } else { b }', 'if #available(iOS 18.0, macOS 26, *) { a } else { b }');
reads('its own version is not later', 'if #available(iOS 18.5, *) { a }', 'if #available(iOS 18.5, *) { a }');
reads('a chain goes on', 'if #available(iOS 26, *) { a } else if #available(iOS 17, *) { b } else { c }', 'if #available(iOS 17, *) { b } else { c }');
reads('in the middle of a chain', 'if x { a } else if #available(iOS 26, *) { b } else { c }', 'if x { a } else { c }');
reads('at the end of one', 'if x { a } else if #available(iOS 26, *) { b }', 'if x { a }');
reads('with other conditions', 'if isOn, #available(iOS 26, *), let y { a } else { b }', 'b');
reads('an expression', 'let style: Style = if #available(iOS 26, *) { .glass } else { .plain }', 'let style: Style = .plain');
reads('nested', 'if #available(iOS 26, *) { a } else { if #available(iOS 26.1, *) { b } else { c } }', 'c');
reads('unavailable', 'if #unavailable(iOS 26) { a } else { b }', 'a');
reads('unavailable, and another', 'if #unavailable(iOS 26), x { a } else { b }', 'if x { a } else { b }');
reads('a guard ends its block', 'func f() {\n guard #available(iOS 26, *) else {\n  return\n }\n glass()\n}\nfunc g() {}', 'func f() { return } func g() {}');
reads('a guard in a case ends the case', 'switch x {\ncase 1:\n guard #available(iOS 26, *) else { return }\n a()\ncase 2:\n b()\n}', 'switch x { case 1: return case 2: b() }');
reads('a declaration for a later iOS is not there', 'import SwiftUI\n@available(iOS 26.0, *)\n@MainActor private struct Glass: View {\n var body: some View { "}" }\n}\nstruct B {}', 'import SwiftUI struct B {}');
reads('with what is written before it', '@MainActor\n@available(iOS 26, *)\nfinal class A { }\nlet b = 1', 'let b = 1');
reads('a property and its initial value', 'struct A {\n @available(iOS 26, *)\n var a: B = {\n  B()\n }()\n var c = 1\n}', 'struct A { var c = 1 }');
reads('a function over several lines', '@available(iOS 26, *)\nfunc a(\n b: Int\n) async throws\n -> Int\n where X: Y {\n 1\n}\nlet c = 1', 'let c = 1');
reads('deprecated is not later', '@available(iOS, introduced: 13, deprecated: 26.0)\nfunc a() {}', '@available(iOS, introduced: 13, deprecated: 26.0) func a() {}');
reads('for another system', '@available(macOS 26, *)\nfunc a() {}', '@available(macOS 26, *) func a() {}');
reads('comments and text are not read', '// if #available(iOS 26, *) { a }\nlet a = "if #available(iOS 26, *) { \\(b("x")) }"', '// if #available(iOS 26, *) { a } let a = "if #available(iOS 26, *) { \\(b("x")) }"');
reads('a brace in a text does not end a branch', 'if #available(iOS 26, *) { a("}") } else { b("{") }', 'b("{")');
reads('a framework it does not have', 'import SwiftUI\nimport FoundationModels\nimport Speech', 'import SwiftUI import Speech');
reads('a case left with nothing', 'switch x {\ncase 1:\n if #available(iOS 26, *) { a }\ndefault: b\n}', 'switch x { case 1: if false {} default: b }');
reads('a guard under a condition of the compiler', 'func f() {\n#if canImport(FoundationModels)\n guard #available(iOS 26, *) else { return }\n #if DEBUG\n a()\n #endif\n b()\n#endif\n}', 'func f() { #if canImport(FoundationModels) return #endif }');
reads('the compiler\'s else is not a branch\'s', '#if os(macOS)\nm\n#else\nif #available(iOS 26, *) { a }\nb\n#endif', '#if os(macOS) m #else b #endif');
