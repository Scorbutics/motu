// What the phone's system shows over the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemKey } from '../dist/device-ui.js';

test('an app left with Back shows the home screen; a request or another app comes before it', () => {
  assert.equal(systemKey(null, null, false), '');
  assert.equal(systemKey(null, null, true), 'home');
  assert.equal(systemKey({ id: 3, kind: 'share' }, null, true), 'p3');
  assert.match(systemKey(null, { id: 'mail', app: 'Mail', intent: {} }, true), /^omail:/);
});
