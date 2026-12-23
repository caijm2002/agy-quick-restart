import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRestarter, posixTarget, prepareHelper } from '../sidecars/restart_btn/restart.mjs';

const identify = async () => ({ port: 8123, wsUrl: 'example' });

test('failure before readiness never requests exit and the next click retries', async () => {
  const trace = [];
  let attempts = 0;
  const restart = createRestarter({
    identify,
    prepare: async (port) => {
      trace.push(port);
      if (++attempts === 1) throw new Error('failed to create helper');
      return async () => trace.push('cancel');
    },
    close: async () => trace.push('close'),
  });
  await Promise.all([restart(), restart()].map(request => assert.rejects(request, /failed to create/)));
  assert.deepEqual(trace, [8123]);
  assert.deepEqual(await restart(), { ok: true });
  assert.deepEqual(trace, [8123, 8123, 'close']);
});

test('CDP failure disarms the helper and releases the restart lock', async () => {
  let cancelled = 0;
  const restart = createRestarter({
    identify,
    prepare: async () => async () => { cancelled++; },
    close: async () => { throw new Error('browser changed'); },
  });
  await assert.rejects(restart(), /browser changed/);
  await assert.rejects(restart(), /browser changed/);
  assert.equal(cancelled, 2);
});

test('concurrent actions share a single attempt, and a cancelled exit can be retried', async () => {
  let helpers = 0, closes = 0, cancelled = 0;
  const restart = createRestarter({
    identify,
    prepare: async () => { helpers++; return async () => { cancelled++; }; },
    close: async () => { closes++; },
    retryMs: 20,
  });
  const [first, second] = await Promise.all([restart(), restart()]);
  assert.deepEqual(first, { ok: true });
  assert.equal(second.alreadyRestarting, true);
  assert.equal((await restart()).alreadyRestarting, true);
  assert.equal(helpers, 1);
  assert.equal(closes, 1);
  await sleep(50);
  assert.equal(cancelled, 1);
  assert.deepEqual(await restart(), { ok: true });
  assert.equal(closes, 2);
});

test('only a ready helper with the expected PID can arm a restart', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'agy test '));
  t.after(() => rmdir(root));
  for (const invalid of [0, 1, NaN, undefined]) {
    await assert.rejects(prepareHelper(8123, { root, launch: async () => invalid }), /did not start/);
  }
  await assert.rejects(prepareHelper(8123, { root, timeout: 0, launch: async () => 9 }), /not become ready/);
  await assert.rejects(prepareHelper(8123, { root, launch: async (_, dir) => {
    await writeFile(join(dir, 'failed'), 'missing executable');
    return 9;
  } }), /missing executable/);
  assert.deepEqual(await readdir(root), []);
  let state;
  const cancel = await prepareHelper(8123, { root, launch: async (_, dir) => {
    state = dir;
    assert.deepEqual(await readdir(dir), []);
    await writeFile(join(dir, 'ready-9'), '');
    return 9;
  } });
  assert.deepEqual((await readdir(state)).sort(), ['armed', 'ready-9']);
  await cancel();
  assert.deepEqual(await readdir(root), []);
});

const desktop = '/opt/Google Antigravity/antigravity';
const mac = '/Applications/Antigravity.app/Contents/MacOS/Antigravity';
const args = (pid, path, port) => pid + ' ' + path + ' --remote-debugging-port=' + port;
const fixture = (rows, path) => ({
  list: async () => rows.join('\n'),
  executable: async () => path,
  check: async (exe) => assert.equal(exe, path),
});

test('Linux relaunches the active desktop binary, preserving its port and spaces', async () => {
  const processes = [
    args(10, desktop, 1234), args(11, desktop, 8123),
    args(12, desktop, 8123) + ' --type=renderer', '13 /usr/bin/node main.mjs',
  ];
  assert.deepEqual(await posixTarget('linux', 8123, fixture(processes, desktop)),
    { pid: 11, exe: desktop, arg: '--remote-debugging-port=8123' });
});

test('macOS retains the running bundle and dynamic port setting', async () => {
  assert.deepEqual(await posixTarget('darwin', 8123, fixture([args(8, mac, 0)], mac)),
    { pid: 8, exe: mac, arg: '--remote-debugging-port=0' });
});

test('missing, ambiguous, inaccessible or Node targets fail before shutdown', async () => {
  const row = args(10, desktop, 0);
  for (const options of [
    fixture([], desktop), fixture([row, args(11, desktop, 0)], desktop),
    fixture([row], '/usr/bin/node'), fixture([args(10, desktop, 1234)], desktop),
    { ...fixture([row], desktop), check: async () => { throw new Error('missing'); } },
  ]) await assert.rejects(posixTarget('linux', 8123, options));
});
