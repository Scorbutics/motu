// `motu lab` end to end, against a product that speaks the lab protocol on stdio
// (packages/lab/test/fixtures/game.mjs). The protocol's own behaviour is tested in packages/lab;
// this pins what the COMMAND does with it: the exit codes, the cached manifest, `--static`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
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

// ── The Ruby adapter, over TCP (packages/lab/adapters/ruby/motu_lab.rb) ───────────────────────────────────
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

const ABOUT = { note: 'one step', calls: ['GET a.test/b'], setting: 'map.id' };
test('what an action says of itself reaches the manifest and describe, from the adapters of the products that give one', () => {
  for (const [spawn, ...tcp] of [[GAME], ...(HAS_RUBY ? [[RUBY_GAME, '--tcp']] : []), ...(spawnSync('python3', ['--version']).status === 0 ? [[`python3 ${join(FIXTURES, 'game.py')}`, '--tcp']] : [])]) {
    const m = JSON.parse(motu('describe', '--spawn', spawn, ...tcp, '--json').out);
    const { params: _, ...about } = m.actions.press;
    assert.deepEqual(about, ABOUT, spawn);
    assert.ok(!('note' in m.states.warp), `${spawn}: none given, none said`);
    assert.match(motu('describe', '--spawn', spawn, ...tcp).out, /press .*one step/);
  }
});

// ── The Python adapter, over TCP (packages/lab/adapters/python/motu_lab.py) ───────────────────────────
const HAS_PYTHON = spawnSync('python3', ['--version']).status === 0;
const PYTHON_SKIP = !HAS_PYTHON && 'no python3';
const PYTHON_GAME = `python3 ${join(FIXTURES, 'game.py')}`;

test('a Python product over TCP: held, mutants killed, its manifest cached', { skip: PYTHON_SKIP }, () => {
  const ev = scratchEvidence(RUBY_FLOWS);
  const r = motu('check', ev, '--spawn', PYTHON_GAME, '--tcp');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /✓ mutation: 4 mutant\(s\) killed/);
  const cached = JSON.parse(readFileSync(join(dirname(ev), 'python-game.manifest.generated.json'), 'utf8'));
  assert.deepEqual(cached.capabilities, ['reset', 'frames']);
  assert.deepEqual(cached.states.party.params, { members: { list: { species: 'string', level: 'int' } } });
});

test('a Python product that ignores a param it declares: exit 1', { skip: PYTHON_SKIP }, () => {
  const r = motu('check', scratchEvidence(RUBY_FLOWS), '--spawn', `${PYTHON_GAME} --ignore-y`, '--tcp', '--no-mutate');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /player\.position is \{"x":10,"y":0\}, expected \{"x":10,"y":12\}/);
});

test('a Python product refuses as the protocol says: bad params, its own refusal, a handler that raises', { skip: PYTHON_SKIP }, () => {
  const r = motu('try', '--spawn', PYTHON_GAME, '--tcp', 'enter warp {"map":"5","x":1}', 'enter warp {"map":9,"x":1}', 'fire crash', 'enter warp {"map":5,"x":1,"y":2}', 'fire press {"button":"DOWN"}');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /refused \(bad-params\): enter: params\.map: wants an int, got "5"/);
  assert.match(r.out, /refused \(refused\): enter: no map 9/);
  assert.match(r.out, /refused \(failed\): fire: fire threw: RuntimeError: boom/);
  assert.match(r.out, /player\.position = \{"x":1,"y":2\}/);
  assert.match(r.out, /player\.position = \{"x":1,"y":3\}/);
});

// ── A Python BACKEND (packages/lab/adapters/python/motu_lab_backend.py), judged by the same sweep ─────
const PYTHON_SHOP = `python3 ${join(FIXTURES, 'shop.py')}`;
const shopSweep = (known = {}) => scratchEvidence(`export const flows = ({ faultSweep }) => faultSweep({
  calls: ['POST mail.test/send', 'POST pay.test/charges/{id}'],
  outcomes: ['unreachable', 'reply-lost', '503', 'killed'],
  enter: { state: 'ordered', params: { amount: 12 } },
  steps: [{ fire: { action: 'settle' } }, { fire: { action: 'tick', params: { job: 'retry' } } }, { fire: { action: 'settle' } }],
  expect: { 'order.state': 'done', charges: [12] }, known: ${JSON.stringify(known)},
});\n`);

test('a Python backend answers the JS sweep, a killed process included', { skip: PYTHON_SKIP }, () => {
  const r = motu('check', shopSweep(), '--spawn', PYTHON_SHOP, '--tcp', '--no-mutate');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /✓ POST pay\.test\/charges\/\{id\} · killed/);
});

test('a Python backend that charges twice is caught, on the lost reply only', { skip: PYTHON_SKIP }, () => {
  const r = motu('check', shopSweep(), '--spawn', `${PYTHON_SHOP} --forgetful`, '--tcp', '--no-mutate');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /charges is \[12,12\], expected \[12\]/);
  assert.equal(r.out.match(/charges is/g).length, 1, r.out);
});

test('a Python backend: knobs, refusals, an unanswered call, and nothing before a state', { skip: PYTHON_SKIP }, () => {
  const r = motu('try', '--spawn', `${PYTHON_SHOP} --reaches`, '--tcp',
    'fire settle', 'enter ordered {"amount":3}', 'fire fail {"call":"GET unrelated.test/x","outcome":"503","times":1}',
    'fire fail {"call":"POST mail.test/send","outcome":"503","times":0}', 'fire settle', 'fire deliver {"copies":1}');
  assert.match(r.out, /enter a state first/);
  assert.match(r.out, /bad-params/);
  assert.match(r.out, /times wants at least 1/);
  assert.match(r.out, /nothing in this environment answers GET nobody\.test\/secret/);
  assert.match(r.out, /nothing is queued/);
});

test('a Python backend stops halfway on a held call, breaks a later one, and settles', { skip: PYTHON_SKIP }, () => {
  const CALL = '"call":"POST pay.test/charges/{id}"';
  const r = motu('try', '--spawn', `${PYTHON_SHOP} --holds`, '--tcp', 'enter ordered {"amount":12}', `fire hold {${CALL}}`, 'fire settle', 'fire release {"times":2}', 'fire release {"times":1}', 'fire by-itself {"ends":true}', 'fire by-itself {"ends":false}',
    'enter ordered {"amount":5}', `fire fail {${CALL},"outcome":"503","times":1,"after":1}`, 'fire settle');
  const [, , , stopped, , released, settled, , , , skipped] = r.out.split(/^(?=enter |fire )/m);
  assert.match(stopped, /held = \["POST pay\.test\/charges\/42"\]/, r.out);
  assert.match(stopped, /charges = \[\]/);
  assert.match(r.out, /refused \(refused\): fire: only 1 call\(s\) are held/);
  assert.match(released, /order\.state = "done"/, r.out);
  assert.match(settled, /order\.state = "over"/, r.out);
  assert.match(skipped, /charges = \[5\]/, r.out);
  assert.match(skipped, /faults\.unmet = \["POST/, r.out);
});

// The three adapters outside JS, each asked by two clients at once.
const WATCHERS = { ruby: [!HAS_RUBY && 'no ruby', 'ruby', 'game.rb'], python: [PYTHON_SKIP, 'python3', 'game.py'] };
for (const [runtime, [skip, bin, file]] of Object.entries(WATCHERS)) {
  test(`${runtime}: each client watches for itself`, { skip }, async () => {
    const { LabClient } = await import('@motujs/lab');
    const { spawnTcpChannel, connectChannel } = await import('@motujs/lab/node');
    const channel = await spawnTcpChannel(bin, [join(FIXTURES, file)]);
    const [a, b] = [new LabClient(channel), new LabClient(await connectChannel('127.0.0.1', channel.port))];
    const got = { a: [], b: [] };
    a.onEvent((e) => got.a.push(e.value));
    b.onEvent((e) => got.b.push(e.value));
    try {
      await a.subscribe('map.id');
      await b.subscribe('map.id');
      await b.unsubscribe('map.id');
      await a.enter('warp', { map: 5, x: 1, y: 1 });
      for (let i = 0; i < 40 && !got.a.length; i++) await new Promise((r) => setTimeout(r, 25));
      assert.equal(got.a.at(-1), 5);
      assert.deepEqual(got.b, []);
    } finally { b.close(); a.close(); }
  });
}

test('describe, health, check and console say whether the product answers, and what is real around it', { skip: PYTHON_SKIP }, () => {
  // Port 9 (discard): nothing listens there.
  const down = `${PYTHON_SHOP} --site=http://127.0.0.1:9/`;
  const described = motu('describe', '--spawn', down, '--tcp');
  assert.equal(described.code, 0, described.out);
  assert.match(described.out, /Orders +replaced +in memory/);
  assert.match(described.out, /Payments +mocked +POST pay\.test/);
  assert.match(described.out, /✗ site http:\/\/127\.0\.0\.1:9\//);
  assert.equal(motu('health', '--spawn', down, '--tcp').code, 2);
  const none = motu('health', '--spawn', PYTHON_SHOP, '--tcp');
  assert.equal(none.code, 2, 'nothing asked is not a pass');
  assert.match(none.out, /declares no `endpoints`/);
  const ev = shopSweep();
  const checked = motu('check', ev, '--spawn', down, '--tcp', '--no-mutate');
  assert.equal(checked.code, 2, checked.out);
  const cached = JSON.parse(readFileSync(join(dirname(ev), 'shop-py.manifest.generated.json'), 'utf8'));
  assert.deepEqual([cached.endpoints, cached.world.Mail.is], [undefined, 'mocked'], 'a port is not committed, what is mocked is');
  const session = spawnSync(process.execPath, [CLI, 'lab', 'console', '--spawn', down, '--tcp'], { input: 'health\nworld\nquit\n', encoding: 'utf8', timeout: 30000 });
  assert.equal(session.stdout.match(/Payments/g).length, 2, session.stdout);
  assert.equal(session.stdout.match(/site http/g).length, 2, session.stdout);
});

test('--timeout holds for --connect too, and must be a number of seconds', { skip: PYTHON_SKIP }, async () => {
  const { spawnTcpChannel } = await import('@motujs/lab/node');
  const channel = await spawnTcpChannel('python3', [join(FIXTURES, 'shop.py'), '--holds']);
  try {
    const steps = ['enter ordered {"amount":1}', 'fire by-itself {"ends":false}'];
    const short = motu('try', '--connect', `127.0.0.1:${channel.port}`, '--timeout', '1', ...steps);
    assert.equal(short.code, 2, short.out);
    assert.match(short.out, /no answer within 1000ms/);
    assert.match(motu('try', '--connect', `127.0.0.1:${channel.port}`, '--timeout', '9', ...steps).out, /did not settle within 3s/);
    assert.match(motu('try', '--connect', '127.0.0.1:1', '--timeout', 'soon').out, /--timeout wants seconds/);
  } finally { channel.close(); }
});

test('motu interrupted stops the product it started', { skip: PYTHON_SKIP }, async () => {
  const { spawn } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'motu-int-'));
  const pidFile = join(dir, 'pid');
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); return ok(); };
  try {
    for (const signal of ['SIGINT', 'SIGTERM']) {
      rmSync(pidFile, { force: true });
      const run = spawn(process.execPath, [CLI, 'lab', 'try', '--tcp', '--spawn', `sh -c 'echo $$ > ${pidFile}; exec sleep 60'`], { stdio: 'ignore' });
      const ended = new Promise((r) => run.once('exit', (_code, s) => r(s)));
      assert.ok(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim()));
      const pid = Number(readFileSync(pidFile, 'utf8'));
      assert.ok(alive(pid));
      run.kill(signal);
      assert.equal(await ended, signal, 'and ends as that signal ends a process');
      assert.ok(await until(() => !alive(pid)), `the product outlived ${signal}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a Python product without reset, driven over --connect: a second flow could not run (exit 2)', { skip: PYTHON_SKIP }, async () => {
  const { spawn } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'motu-py-'));
  const portFile = join(dir, 'port');
  const game = spawn('python3', [join(FIXTURES, 'game.py'), '--no-reset'], { env: { ...process.env, MOTU_LAB_PORT_FILE: portFile }, stdio: 'ignore' });
  try {
    const t0 = Date.now();
    while (!existsSync(portFile) && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 50));
    const port = readFileSync(portFile, 'utf8').trim();
    const flows = { a: { enter: { state: 'warp', params: { map: 5, x: 1 } }, steps: [{ expect: { 'map.id': 5 } }] }, b: { enter: { state: 'warp', params: { map: 2, x: 1 } }, steps: [{ expect: { 'map.id': 2 } }] } };
    const r = motu('check', scratchEvidence(`export const flows = ${JSON.stringify(flows)};\n`), '--connect', `127.0.0.1:${port}`, '--no-mutate');
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /declares no `reset`/);
  } finally {
    game.kill('SIGTERM');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('motu lab parses its own flags: only --spawn/--connect/--write/--timeout take a value', async () => {
  const { parseLabArgs } = await import('../src/commands/lab/index.mjs');
  assert.deepEqual(parseLabArgs(['--spawn', 'g', '--tcp', 'enter a', '--json', 'fire b']), { _: ['enter a', 'fire b'], spawn: 'g', tcp: true, json: true });
  assert.throws(() => parseLabArgs(['--spawn']), /--spawn wants a value/);
});

// ── motu lab probe: the product's channels, from its system calls (strace, Linux) ───────────────
const HAS_STRACE = process.platform === 'linux' && spawnSync('strace', ['-qq', '-e', 'trace=none', 'true']).status === 0;

test('probe: driven over the lab, the save one step wrote is named on that step — and nothing on the step that wrote none', { skip: (!HAS_RUBY || !HAS_STRACE) && 'needs ruby and strace (ptrace allowed)' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-probe-test-'));
  const save = join(dir, 'slot1');
  const r = spawnSync(process.execPath, [CLI, 'lab', 'probe', '--spawn', RUBY_GAME, '--tcp', 'fire press {"button":"DOWN"}', 'fire save', '--json'], {
    encoding: 'utf8', timeout: 60000, env: { ...process.env, NO_COLOR: '1', RUBY_GAME_SAVE: save },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const report = JSON.parse(r.stdout);
  const [press, saving] = report.steps;
  assert.deepEqual(press.written, [], 'a press writes nothing');
  assert.deepEqual(saving.written.sort(), [save, `${save}.tmp`].sort(), 'the save, written aside then renamed');
  assert.ok(report.witness.stdout.bytes > 0, 'the fixture prints its prompt on stdout');
  assert.ok(!report.both.connections.some((c) => c.kind === 'TCP'), 'motu\'s own connection is not reported as the product\'s');
  assert.ok(existsSync(save));
  rmSync(dir, { recursive: true, force: true });
});

test('probe: a Python product\'s save is named on the step that wrote it', { skip: (PYTHON_SKIP || !HAS_STRACE) && 'needs python3 and strace (ptrace allowed)' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-probe-test-'));
  const save = join(dir, 'slot1');
  const r = spawnSync(process.execPath, [CLI, 'lab', 'probe', '--spawn', PYTHON_GAME, '--tcp', 'fire press {"button":"DOWN"}', 'fire save', '--json'], {
    encoding: 'utf8', timeout: 60000, env: { ...process.env, NO_COLOR: '1', PYTHON_GAME_SAVE: save },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const [press, saving] = JSON.parse(r.stdout).steps;
  assert.deepEqual(press.written, [], 'a press writes nothing');
  assert.deepEqual(saving.written.sort(), [save, `${save}.tmp`].sort(), 'the save, written aside then renamed');
  rmSync(dir, { recursive: true, force: true });
});

test('probe: no strace is "could not run" (exit 2), never an empty report', () => {
  const r = spawnSync(process.execPath, [CLI, 'lab', 'probe', '--spawn', 'true', '--for', '1'], { encoding: 'utf8', timeout: 30000, env: { NO_COLOR: '1', PATH: '/nonexistent' } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /could not run: (strace is not installed|the probe reads system calls with strace, which is Linux only)/);
});

// ── motu lab console: a session from the manifest, kept only when it asserted and held ───────────
const consoleRun = (evidence, lines, spawnCmd = RUBY_GAME) => spawnSync(process.execPath, [CLI, 'lab', 'console', ...(evidence ? [evidence] : []), '--spawn', spawnCmd, '--tcp'], {
  encoding: 'utf8', timeout: 60000, input: `${lines.join('\n')}\n`, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
});
const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

test('console: params checked before sending, a kept session is evidence lab check holds', { skip: !HAS_RUBY && 'no ruby' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-console-'));
  const ev = join(dir, 'kept.evidence.mjs');
  const r = consoleRun(ev, ['enter warp {"map":"5","x":1}', 'enter warp {"map":5,"x":1}', 'expect map.id 5', 'fire press {"button":"DOWN"}', 'expect player.position {"x":1,"y":1}', 'keep "down one"', 'quit']);
  const out = plain(r.stdout);
  assert.equal(r.status, 0, out + r.stderr);
  assert.match(out, /params\.map: wants an int, got "5"/);
  assert.match(out, /✓ kept as "down one"/);
  const check = motu('check', ev, '--spawn', RUBY_GAME, '--tcp');
  assert.equal(check.code, 0, check.out);
  assert.match(check.out, /✓ down one/);
  rmSync(dir, { recursive: true, force: true });
});

test('console: a step that asserts nothing, or an expectation that failed, is never kept', { skip: !HAS_RUBY && 'no ruby' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'motu-console-'));
  const ev = join(dir, 'kept.evidence.mjs');
  const bare = plain(consoleRun(ev, ['enter warp {"map":5,"x":1}', 'expect map.id 5', 'fire press {"button":"DOWN"}', 'keep "bare"', 'quit']).stdout);
  assert.match(bare, /not kept: 1 step\(s\) assert nothing/);
  const wrong = consoleRun(ev, ['enter warp {"map":5,"x":1}', 'expect map.id 6', 'keep "wrong"', 'quit']);
  assert.equal(wrong.status, 1, 'a failed expectation is exit 1');
  assert.match(plain(wrong.stdout), /✗ map\.id is 5, expected 6[\s\S]*not kept: an expectation did not hold/);
  assert.ok(!existsSync(ev), 'nothing was written');
  rmSync(dir, { recursive: true, force: true });
});

test('console: keep appends into a hand-written flows object, and refuses a name already there', async () => {
  const { template } = await import('../src/commands/lab/console.mjs');
  const { appendLabFlow: appendFlow } = await import('../src/lib/evidence-writer.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'motu-console-'));
  const ev = join(dir, 'game.evidence.mjs');
  writeFileSync(ev, `// "}" in a comment\nexport const flows = {\n  'first': { enter: { state: 'a', params: { s: "}{" } }, steps: [] }\n};\nexport const after = 1;\n`);
  assert.equal(appendFlow(ev, 'second', { enter: { state: 'b', params: {} }, steps: [] }).ok, true);
  const mod = await import(`file://${ev}?t=${Date.now()}`);
  assert.deepEqual(Object.keys(mod.flows), ['first', 'second']);
  assert.equal(mod.after, 1);
  assert.equal(appendFlow(ev, 'first', { enter: { state: 'a', params: {} }, steps: [] }).ok, false);
  assert.deepEqual(template({ kind: 'record', fields: { map: { kind: 'scalar', name: 'int' }, y: { kind: 'optional', of: { kind: 'scalar', name: 'int' } }, dir: { kind: 'enum', values: ['up', 'down'] }, team: { kind: 'list', of: { kind: 'scalar', name: 'string' } } } }), { map: 0, dir: 'up', team: [] });
  rmSync(dir, { recursive: true, force: true });
});

// ── The JVM adapter (packages/lab/adapters/kotlin/MotuLab.kt), compiled with the Kotlin compiler Gradle cached ──
function kotlinGame() {
  const cache = join(process.env.HOME ?? '', '.gradle/caches/modules-2/files-2.1');
  const find = (group, name, version) => {
    const dir = join(cache, group, name, version);
    if (!existsSync(dir)) return null;
    for (const hash of readdirSync(dir)) { const f = join(dir, hash, `${name}-${version}.jar`); if (existsSync(f)) return f; }
    return null;
  };
  const stdlib = find('org.jetbrains.kotlin', 'kotlin-stdlib', '2.5.0');
  const cp = [find('org.jetbrains.kotlin', 'kotlin-compiler-embeddable', '2.5.0'), stdlib, find('org.jetbrains.kotlin', 'kotlin-script-runtime', '2.5.0'),
    find('org.jetbrains.kotlin', 'kotlin-reflect', '2.4.10'), find('org.jetbrains.kotlin', 'kotlin-daemon-embeddable', '2.5.0'),
    find('org.jetbrains.intellij.deps', 'trove4j', '1.0.20200330'), find('org.jetbrains.kotlinx', 'kotlinx-coroutines-core-jvm', '1.8.0'), find('org.jetbrains', 'annotations', '13.0')];
  if (cp.some((x) => !x) || spawnSync('java', ['-version']).status !== 0) return null;
  const out = mkdtempSync(join(tmpdir(), 'motu-kotlin-game-'));
  const r = spawnSync('java', ['-cp', cp.join(':'), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib', '-no-reflect', '-cp', stdlib, '-d', out,
    resolve(HERE, '../../lab/adapters/kotlin/MotuLab.kt'), join(FIXTURES, 'Game.kt')], { encoding: 'utf8', timeout: 180000 });
  if (r.status !== 0) throw new Error(`the Kotlin adapter does not compile:\n${r.stderr}`);
  return { cmd: `java -cp ${out}:${stdlib} GameKt`, out };
}
const KOTLIN = (() => { try { return kotlinGame(); } catch (e) { return { error: e.message }; } })();
const KOTLIN_SKIP = !KOTLIN && 'no java, or no Kotlin 2.5.0 compiler in the Gradle cache';
after(() => { if (KOTLIN?.out) rmSync(KOTLIN.out, { recursive: true, force: true }); });

test('the JVM adapter compiles', { skip: KOTLIN_SKIP }, () => {
  assert.ok(!KOTLIN.error, KOTLIN.error);
});

test('a Kotlin product over TCP: held with its mutants killed, and a param it ignores is exit 1', { skip: KOTLIN_SKIP || (KOTLIN?.error && 'does not compile') }, () => {
  const ev = scratchEvidence(RUBY_FLOWS);
  const ok = motu('check', ev, '--spawn', KOTLIN.cmd, '--tcp');
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /✓ mutation: 4 mutant\(s\) killed/);
  assert.ok(existsSync(join(dirname(ev), 'kotlin-game.manifest.generated.json')));
  const bad = motu('check', ev, '--spawn', `${KOTLIN.cmd} --ignore-y`, '--tcp', '--no-mutate');
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /player\.position is \{"x":10,"y":0\}, expected \{"x":10,"y":12\}/);
});

test('a Kotlin product\'s note reaches the manifest', { skip: KOTLIN_SKIP || (KOTLIN?.error && 'does not compile') }, () => {
  const m = JSON.parse(motu('describe', '--spawn', KOTLIN.cmd, '--tcp', '--json').out);
  const { params: _, ...about } = m.actions.press;
  assert.deepEqual(about, ABOUT);
  assert.ok(!('note' in m.states.warp));
});

test('a Kotlin product refuses as the protocol says: bad params, its own refusal, a handler that throws', { skip: KOTLIN_SKIP || (KOTLIN?.error && 'does not compile') }, () => {
  const r = motu('try', '--spawn', KOTLIN.cmd, '--tcp', 'enter warp {"map":"5","x":1}', 'enter warp {"map":9,"x":1}', 'fire crash', 'enter warp {"map":5,"x":1,"y":2}');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /refused \(bad-params\): enter: params\.map: wants an int, got "5"/);
  assert.match(r.out, /refused \(refused\): enter: no map 9/);
  assert.match(r.out, /refused \(failed\): fire: fire threw: IllegalStateException: boom/);
  assert.match(r.out, /player\.position = \{"x":1,"y":2\}/);
});

test('evidence may export `flows` as a function, which is handed what builds them', () => {
  const flow = (y) => `export const flows = ({ faultSweep, declaredCalls }) => {
    if (declaredCalls({ operations: { pay: { calls: ['GET a.test/b'] } } }).length !== 1 || !faultSweep) throw new Error('not handed over');
    return { 'warp lands': { enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } }, steps: [{ expect: { 'player.position': { x: 10, y: ${y} } } }] } };
  };\n`;
  assert.equal(motu('check', scratchEvidence(flow(12)), '--no-mutate', '--spawn', GAME).code, 0);
  assert.equal(motu('check', scratchEvidence(flow(13)), '--no-mutate', '--spawn', GAME).code, 1);
});

test('a served backend: nothing to deliver, `settle` waits for what started by itself, and a call nobody answers is read, not thrown', { skip: PYTHON_SKIP }, () => {
  const r = motu('try', '--spawn', `${PYTHON_SHOP} --served --reaches`, '--tcp', 'enter ordered {"amount":12}', 'fire settle');
  assert.equal(r.code, 0, r.out);
  const settled = r.out.slice(r.out.indexOf('fire settle'));
  assert.match(settled, /order\.state = "done"/);
  assert.match(settled, /calls\.received = \[\{"call":"GET nobody\.test\/secret","answer":"unanswered"\},\{"call":"POST pay\.test\/charges\/42","answer":"200"\}/);
  assert.doesNotMatch(r.out, /queue|deliveries/);
  assert.match(motu('try', '--spawn', `${PYTHON_SHOP} --served`, '--tcp', 'enter ordered {"amount":1}', 'fire deliver {"copies":1}').out, /refused/);
});

test('open: the page drives the product, for this computer and for the page it served only', async () => {
  const { serveLab } = await import('../src/commands/lab/open.mjs');
  const { LabClient } = await import('@motujs/lab');
  const { spawnChannel } = await import('@motujs/lab/node');
  const flow = (x, seen) => ({ enter: { state: 'warp', params: { map: 5, x, y: 12 } }, steps: [{ expect: { 'player.position': { x: seen, y: 12 } } }] });
  let opened = 0;
  let client;
  const lab = await serveLab({
    open: async () => { opened++; client = new LabClient(spawnChannel(process.execPath, [join(FIXTURES, 'game.mjs')])); return client; },
    flows: { lands: flow(10, 10), 'does not': flow(10, 11) },
  });
  try {
    const page = await (await fetch(lab.url)).text();
    const secret = /"secret":"([\w-]+)"/.exec(page)[1];
    const ask = async (path, body, headers = { 'x-motu-lab': secret }) => {
      const r = await fetch(new URL(path, lab.url), { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
      return { status: r.status, ...(await r.json()) };
    };
    assert.equal((await ask('view', null, {})).status, 403);
    assert.equal((await ask('act', { verb: 'reset' }, { 'x-motu-lab': 'guess' })).status, 403);
    // A name of another site pointed at this address: fetch cannot forge Host, a plain request can.
    const { request } = await import('node:http');
    const elsewhere = await new Promise((done) => request(lab.url, { headers: { host: 'evil.example' } }, (res) => { res.resume(); done(res.statusCode); }).end());
    assert.equal(elsewhere, 403);
    assert.equal(opened, 0, 'none of them reached the product');

    assert.deepEqual(await ask('act', { verb: 'enter', name: 'warp', params: { map: 5, x: 3, y: 4 } }), { status: 200, ok: true });
    const view = await ask('view');
    assert.deepEqual(view.facts['player.position'], { value: { x: 3, y: 4 } });
    assert.deepEqual(view.flows.map((f) => f.name), ['lands', 'does not']);
    assert.match((await ask('act', { verb: 'enter', name: 'warp', params: { map: 5 } })).error, /x/);
    assert.match((await ask('act', { verb: 'describe' })).error, /not something/);
    assert.deepEqual((await ask('act', { play: 'lands' })).played, 'held');
    const wrong = await ask('act', { play: 'does not' });
    assert.equal(wrong.played, 'failed');
    assert.match(wrong.why.join(), /player\.position.*11/);
    assert.equal(opened, 1, 'a replay uses the page\'s own connection');
    client.close();
    await ask('view');
    assert.equal((await ask('view')).status, 200, 'the product started again is found again');
    assert.equal(opened, 2);
  } finally { await lab.close(); }
});

test('check: several files, only the flows named, side by side, and what one lacks is said', () => {
  const lands = (x, extra = '') => `{ enter: { state: 'warp', params: { map: 5, x: ${x}, y: 4 } }, steps: [{ expect: { 'map.id': 5, 'player.position': { x: ${x}, y: 4 } } }]${extra} }`;
  const one = scratchEvidence(`export const flows = { '1 left': ${lands(3, ", show: ['map.id']")}, '2 right': ${lands(4)}, '10 far': ${lands(5)} };`);
  const other = scratchEvidence(`export const mutate = false;\nexport const flows = { '3 wants': ${lands(6, ", needs: ['MOTU_NO_SUCH']")}, '4 none': ${lands(7)} };`);

  const all = motu('check', one, other, '--spawn', GAME, '--jobs', '3');
  assert.equal(all.code, 2, all.out);
  assert.match(all.out, /3 wants[\s\S]*it needs MOTU_NO_SUCH set/);
  assert.match(all.out, /map\.id = 5/);
  assert.equal(all.out.match(/mutant\(s\) killed/g).length, 3, 'the second file asks for no mutation');
  assert.deepEqual(['1 left', '2 right', '10 far'].map((n) => all.out.indexOf(n)).toSorted((a, b) => a - b), ['1 left', '2 right', '10 far'].map((n) => all.out.indexOf(n)), 'told in the order written');

  const some = motu('check', one, other, '--spawn', GAME, '--only', '2,4');
  assert.equal(some.code, 0, some.out);
  assert.match(some.out, /2 right[\s\S]*4 none/);
  assert.doesNotMatch(some.out, /1 left|10 far|3 wants/);

  assert.equal(motu('check', one, '--spawn', GAME, '--only', 'zzz').code, 2);
  assert.match(motu('check', one, '--connect', '127.0.0.1:1', '--jobs', '2').out, /--jobs starts a product per job/);
});

test('--output keeps what a product prints', { skip: PYTHON_SKIP }, () => {
  const file = join(mkdtempSync(join(tmpdir(), 'motu-lab-')), 'said.log');
  const r = motu('describe', '--spawn', PYTHON_SHOP, '--tcp', '--output', file);
  assert.equal(r.code, 0, r.out);
  assert.match(readFileSync(file, 'utf8'), /shop-py listening/);
});
