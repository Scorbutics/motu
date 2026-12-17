// The one writer `lab console keep` and `lagoon try --keep` share: a kept flow lands at the end of the
// literal its export opens — never inside whatever follows it — and a duplicate name is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendLabFlow, appendRegionFlow } from '../src/lib/evidence-writer.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'motu-evidence-'));

test('a region flow lands in scenarios, not in an array declared after it', async () => {
  const file = join(tmp(), 'group.evidence.mjs');
  writeFileSync(file, [
    "export const scenarios = [",
    "  { name: 'first', steps: [{ expect: { a: 1 } }] }, // a ] in a comment",
    "  { name: 'second ]; tricky', steps: [] }",
    "];",
    "export const extra = ['not', 'a', 'flow'];",
    '',
  ].join('\n'));
  assert.equal(appendRegionFlow(file, { name: 'kept', steps: [{ expect: { b: 2 } }] }).ok, true);
  const m = await import(`${file}?${Date.now()}`);
  assert.deepEqual(m.scenarios.map((s) => s.name), ['first', 'second ]; tricky', 'kept']);
  assert.deepEqual(m.extra, ['not', 'a', 'flow']);
  const again = appendRegionFlow(file, { name: 'first', steps: [] });
  assert.equal(again.ok, false);
  assert.match(again.why, /already there/);
  assert.match(again.literal, /"name":"first"/);
});

test('a lab flow is created into a new file and appended to an existing one', async () => {
  const file = join(tmp(), 'game.evidence.mjs');
  assert.equal(appendLabFlow(file, 'one', { enter: { state: 'a' }, steps: [] }).ok, true);
  assert.equal(appendLabFlow(file, 'two', { enter: { state: 'b' }, steps: [] }).ok, true);
  const m = await import(`${file}?${Date.now()}`);
  assert.deepEqual(Object.keys(m.flows), ['one', 'two']);
  assert.equal(appendLabFlow(file, 'one', { steps: [] }).ok, false);
});

test('a file whose export it cannot read is refused with the literal, untouched', () => {
  const file = join(tmp(), 'odd.evidence.mjs');
  writeFileSync(file, 'export default [];\n');
  const r = appendRegionFlow(file, { name: 'x', steps: [] });
  assert.equal(r.ok, false);
  assert.match(r.why, /no `export const scenarios/);
  assert.equal(readFileSync(file, 'utf8'), 'export default [];\n');
});
