// node --test oracle/compare/protocol.test.mjs
// The protocol a renderer and the lagoon speak is in two repositories (swift/Sources/MotuProtocol, which the iOS renderer
// is built from, and Outrigger's copy): what one says the other must read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const ours = new URL('../../swift/Sources/MotuProtocol/', import.meta.url), theirs = new URL('../../swift/linux-renderer/Sources/MotuProtocol/', import.meta.url);
test('Outrigger speaks the protocol motu speaks', { skip: !existsSync(theirs) && 'git submodule update --init' }, () => {
  assert.deepEqual(readdirSync(theirs).sort(), readdirSync(ours).sort());
  for (const f of readdirSync(ours)) assert.equal(readFileSync(new URL(f, theirs), 'utf8'), readFileSync(new URL(f, ours), 'utf8'), f);
});
