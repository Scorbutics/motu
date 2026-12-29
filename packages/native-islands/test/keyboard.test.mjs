// When a lift on the live screen brings the page's keyboard up, puts it away, or leaves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyboardAfterLift } from '../dist/keyboard.js';

const notes = { left: 10, top: 100, right: 300, bottom: 140 };
const at = (x, y) => ({ x, y });
const tap = (pointer, p, fields = [notes]) => keyboardAfterLift(pointer, p, p, fields);

test('a finger brings the keyboard up on a text field, and puts it away anywhere else', () => {
  assert.equal(tap('touch', at(50, 120)), 'show');
  assert.equal(tap('touch', at(50, 300)), 'hide');
});

test('a scroll leaves the keyboard as it is, wherever it ends', () => {
  assert.equal(keyboardAfterLift('touch', at(50, 300), at(50, 120), [notes]), 'leave');
  assert.equal(keyboardAfterLift('touch', undefined, at(50, 300), [notes]), 'leave');
});

test('a mouse keeps typing wherever it clicks; so does a finger when no field is known', () => {
  assert.equal(tap('mouse', at(50, 300)), 'show');
  assert.equal(tap('touch', at(50, 300), []), 'show');
});
