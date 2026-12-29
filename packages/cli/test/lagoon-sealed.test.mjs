// A published lagoon is sealed; the page a crawl or a recording drives against this computer's renderer is
// not, and cannot be published. (Sealing that one too left CI's recorded lagoons with every state in error.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, '../../../examples/android-hello/motu');
const dir = mkdtempSync(join(tmpdir(), 'motu-sealed-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const publish = (...args) => {
  const r = spawnSync(process.execPath, [resolve(HERE, '../src/cli.mjs'), 'lagoon', 'publish', '--no-native-recorded', ...args], { cwd: APP, encoding: 'utf8', timeout: 90000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

test('a page is sealed unless it was asked for this computer\'s renderer', () => {
  const [sealed, live] = [join(dir, 'sealed.html'), join(dir, 'live.html')];
  for (const [file, more] of [[sealed, []], [live, ['--live']]]) {
    const r = publish('--out', file, ...more);
    assert.equal(r.code, 0, r.out);
  }
  assert.match(readFileSync(sealed, 'utf8'), /window\.__MOTU_SEALED__=true/);
  assert.doesNotMatch(readFileSync(live, 'utf8'), /window\.__MOTU_SEALED__=true/);
});

test('--live is never published, nor is a renderer process', () => {
  for (const more of [['--live'], ['--native-server', 'wss://x']]) {
    const r = publish('--remote', 'http://127.0.0.1:1', ...more);
    assert.equal(r.code, 1);
    assert.match(r.out, /sealed/);
  }
});

test('the crawl asks for a live page', () => {
  assert.match(readFileSync(resolve(HERE, '../src/commands/lagoon-crawl.mjs'), 'utf8'), /'publish', '--out', out, .*'--live'/);
});
