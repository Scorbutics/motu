import assert from 'node:assert/strict';
import test from 'node:test';
import { dated } from '../page/dated.js';

const now = new Date('2027-01-11T00:00:00Z');
test('a month that is over is counted to its end, across a year', () => {
  assert.equal(dated('"{{-1 0}}" "{{-1 1}}"', now), '"2026-12-01T00:00:00Z" "2026-12-31T23:59:59Z"');
});
test('this month is counted to now: nothing of it is yet to come', () => {
  assert.equal(dated('{{0 0.5}} {{0 1}}', now), '2027-01-06T00:00:00Z 2027-01-11T00:00:00Z');
});
test('what is not a date stays', () => assert.equal(dated('{{name}} 1 0', now), '{{name}} 1 0'));
