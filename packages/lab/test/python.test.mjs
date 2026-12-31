// The Python adapters around a backend: the outside, the process kept here, the processes of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { formatReport, LabClient, runLabFlowsBeside } from '../src/index.mjs';
import { spawnTcpChannel } from '../src/node.mjs';
import { flows } from './fixtures/store.evidence.mjs';

const PYTHON = process.env.MOTU_LAB_TEST_PYTHON ?? 'python3'; // one that has httpx, starlette, uvicorn, sqlalchemy, alembic, time-machine
const file = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const has = (code) => spawnSync(PYTHON, ['-c', code]).status === 0;

test('with the standard library alone', { skip: !has('') && 'no python3' }, () => {
  const r = spawnSync(PYTHON, [file('outside_checks.py')], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
});

const skip = !has('import httpx, starlette, uvicorn, sqlalchemy, alembic, time_machine') && 'its packages are not installed (MOTU_LAB_TEST_PYTHON)';
for (const [how, ...flag] of [['in this process, at the lab\'s hour'], ['in a process of its own', '--served']]) {
  test(`one store, one evidence: ${how}`, { skip, timeout: 120000 }, async () => {
    const report = await runLabFlowsBeside({
      jobs: 3, flows, mutate: false,
      open: async () => new LabClient(await spawnTcpChannel(PYTHON, [file('store/store.py'), ...flag], { timeoutMs: 40000 }), { timeoutMs: 40000 }),
    });
    assert.equal(report.exit, 0, formatReport(report));
    assert.deepEqual(report.flows.map((f) => f.name), Object.keys(flows));
  });
}
