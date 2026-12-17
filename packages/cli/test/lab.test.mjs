// `motu lab` end to end, against a product that speaks the lab protocol on stdio
// (packages/lab/test/fixtures/game.mjs). The protocol's own behaviour is tested in packages/lab;
// this pins what the COMMAND does with it: the exit codes, the cached manifest, `--static`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, '../src/cli.mjs');
const FIXTURES = resolve(HERE, '../../lab/test/fixtures');
const GAME = `${process.execPath} ${join(FIXTURES, 'game.mjs')}`;

const motu = (...args) => {
  const r = spawnSync(process.execPath, [CLI, 'lab', ...args], { encoding: 'utf8', timeout: 60000, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
  // The CLI colours regardless of NO_COLOR; read what a person reads.
  return { code: r.status, out: `${r.stdout}${r.stderr}`.replace(/\x1b\[[0-9;]*m/g, "") };
};

// The evidence is copied out so the cached manifest each run writes lands in a scratch directory.
function scratchEvidence(body) {
  const dir = mkdtempSync(join(tmpdir(), 'motu-lab-'));
  const file = join(dir, 'game.evidence.mjs');
  writeFileSync(file, body ?? `export const flows = ${JSON.stringify({
    'warp lands on the requested tile': {
      enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } },
      steps: [{ expect: { 'map.id': 5, 'player.position': { x: 10, y: 12 } } }],
    },
  })};\n`);
  return file;
}

test('a product that holds its evidence: exit 0, and the manifest is cached beside the evidence', () => {
  const ev = scratchEvidence();
  const r = motu('check', ev, '--spawn', GAME);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /✓ warp lands on the requested tile/);
  assert.match(r.out, /mutation: \d+ mutant\(s\) killed/);
  const cached = JSON.parse(readFileSync(join(dirname(ev), 'stdio-game.manifest.generated.json'), 'utf8'));
  assert.deepEqual(Object.keys(cached.states), ['warp']);
});

test('a product that ignores a param it declares: exit 1, naming what it read', () => {
  const r = motu('check', scratchEvidence(), '--spawn', `${GAME} --ignore-y`);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /player\.position is \{"x":10,"y":0\}, expected \{"x":10,"y":12\}/);
});

test('a product that never answers: exit 2, INCONCLUSIVE — never a failure', () => {
  const r = motu('check', scratchEvidence(), '--spawn', `${process.execPath} -e "process.exit(3)"`);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /INCONCLUSIVE/);
});

test('--static holds evidence to the cached manifest with nothing running', () => {
  const ev = scratchEvidence(`export const flows = { stale: { enter: { state: 'warp', params: { map: 5, x: 1 } }, steps: [{ expect: { 'battle.active': true } }] } };\n`);
  const none = motu('check', ev, '--static');
  assert.equal(none.code, 2, 'no cached manifest yet: could not run');
  assert.match(none.out, /no cached manifest/);
  assert.equal(motu('describe', '--spawn', GAME, '--write', ev).code, 0);
  const r = motu('check', ev, '--static');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /expects fact "battle\.active", which the product does not report/);
});

test('try shows what each step moved, and a refusal', () => {
  const r = motu('try', '--spawn', GAME, 'enter warp {"map":5,"x":1}', 'fire press {"button":"DOWN"}', 'enter warp {"map":9,"x":1}');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /~ map\.id = 5 {2}\(was 1\)/);
  assert.match(r.out, /~ player\.position = \{"x":1,"y":1\} {2}\(was \{"x":1,"y":0\}\)/);
  assert.match(r.out, /refused \(refused\): enter: no map 9/);
});

// ── The Ruby adapter, over TCP (packages/lab/ruby/motu_lab.rb) ───────────────────────────────────
const HAS_RUBY = spawnSync('ruby', ['-v']).status === 0;
const RUBY_GAME = `ruby ${join(FIXTURES, 'game.rb')}`;
const RUBY_FLOWS = `export const flows = ${JSON.stringify({
  'warp lands on the requested tile': {
    enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } },
    steps: [{ expect: { 'map.id': 5, 'player.position': { x: 10, y: 12 } } }],
  },
})};\n`;

test('a Ruby product over TCP: held, mutants killed, its manifest cached', { skip: !HAS_RUBY && 'no ruby' }, () => {
  const ev = scratchEvidence(RUBY_FLOWS);
  const r = motu('check', ev, '--spawn', RUBY_GAME, '--tcp');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /✓ mutation: 4 mutant\(s\) killed/);
  assert.ok(existsSync(join(dirname(ev), 'ruby-game.manifest.generated.json')));
});

test('a Ruby product that ignores a param it declares: exit 1', { skip: !HAS_RUBY && 'no ruby' }, () => {
  const r = motu('check', scratchEvidence(RUBY_FLOWS), '--spawn', `${RUBY_GAME} --ignore-y`, '--tcp', '--no-mutate');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /player\.position is \{"x":10,"y":0\}, expected \{"x":10,"y":12\}/);
});

test('try over TCP runs every step — none is taken as a flag\'s value — and a raising handler is refused', { skip: !HAS_RUBY && 'no ruby' }, () => {
  const r = motu('try', '--spawn', RUBY_GAME, '--tcp', 'enter warp {"map":5,"x":1}', 'enter warp {"map":"5","x":1}');
  assert.match(r.out, /enter warp \{"map":5,"x":1\}\n.*map\.id = 5/);
  assert.match(r.out, /refused \(bad-params\): enter: params\.map: wants an int, got "5"/);
  const c = motu('try', '--spawn', RUBY_GAME, '--tcp', 'fire crash');
  assert.equal(c.code, 1, c.out);
  assert.match(c.out, /refused \(failed\): fire: fire threw: RuntimeError: boom/);
});

test('motu lab parses its own flags: only --spawn/--connect/--write/--timeout take a value', async () => {
  const { parseLabArgs } = await import('../src/commands/lab.mjs');
  assert.deepEqual(parseLabArgs(['--spawn', 'g', '--tcp', 'enter a', '--json', 'fire b']), { _: ['enter a', 'fire b'], spawn: 'g', tcp: true, json: true });
  assert.throws(() => parseLabArgs(['--spawn']), /--spawn wants a value/);
});
