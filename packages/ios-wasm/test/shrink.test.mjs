import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kept, trimLocales } from '../shrink.mjs';

/** An ICU common data package inside other bytes, as a module holds it. */
function packaged(files, before = 32) {
  const names = Object.keys(files).sort(), align = (n) => (n + 15) & ~15;
  const toc = Buffer.alloc(4 + 8 * names.length + names.reduce((n, x) => n + x.length + 5, 0));
  toc.writeUInt32LE(names.length, 0);
  let name = 4 + 8 * names.length, at = align(toc.length);
  const parts = [];
  names.forEach((n, i) => {
    toc.writeUInt32LE(name, 4 + 8 * i);
    toc.writeUInt32LE(at, 8 + 8 * i);
    name += toc.write(`icu/${n}`, name, 'latin1') + 1;
    const content = Buffer.alloc(align(files[n].length));
    content.write(files[n], 0, 'latin1');
    parts.push(content);
    at += content.length;
  });
  const header = Buffer.alloc(32);
  header.writeUInt16LE(32, 0);
  header[2] = 0xda; header[3] = 0x27;
  header.write('CmnD', 12, 'latin1');
  return Buffer.concat([Buffer.alloc(before, 0xee), header, toc, Buffer.alloc(align(toc.length) - toc.length), ...parts, Buffer.alloc(16, 0xee)]);
}

function read(bytes) {
  const base = 32 + 32, count = bytes.readUInt32LE(base), out = {};
  for (let i = 0; i < count; i++) {
    const name = base + bytes.readUInt32LE(base + 4 + 8 * i), from = base + bytes.readUInt32LE(base + 8 + 8 * i);
    out[bytes.toString('latin1', name, bytes.indexOf(0, name))] = bytes.toString('latin1', from, bytes.indexOf(0, from));
  }
  return out;
}

test('a language keeps its own files and those of none', () => {
  for (const f of ['root.res', 'en.res', 'curr/en_GB.res', 'zone/tzdbNames.res', 'res_index.res', 'supplementalData.res', 'uts46.nrm', 'coll/ucadata.icu', 'brkitr/line.brk', 'translit/root.res']) assert.ok(kept(f, ['en']), f);
  for (const f of ['fr.res', 'curr/zh_Hans_CN.res', 'coll/de__PHONEBOOK.res', 'brkitr/thaidict.dict', 'ibm-37_P100-1995.cnv']) assert.ok(!kept(f, ['en']), f);
  assert.ok(kept('brkitr/cjdict.dict', ['ja']));
});

test('the trimmed package holds what was kept, unchanged, at the same address and size', () => {
  const files = { 'curr/en.res': 'pounds', 'curr/fr.res': 'livres', 'en.res': 'english', 'fr.res': 'francais', 'root.res': 'root', 'thaidict.dict': 'words', 'zone/zu.res': 'the last' };
  const module = packaged(files), trimmed = trimLocales(module, ['en']);
  assert.equal(trimmed.bytes.length, module.length);
  assert.deepEqual(read(trimmed.bytes), { 'icu/curr/en.res': 'pounds', 'icu/en.res': 'english', 'icu/root.res': 'root', 'icu/zone/zu.res': 'the last' });
  assert.deepEqual(trimmed.bytes.subarray(0, 64), module.subarray(0, 64));
  assert.deepEqual(trimmed.bytes.subarray(-16), module.subarray(-16));
  assert.ok(!trimmed.bytes.includes('francais'));
});

test('a module without the data says so', () => assert.throws(() => trimLocales(Buffer.alloc(64), ['en']), /no ICU data/));
