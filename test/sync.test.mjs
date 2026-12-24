import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';

const file = 'sidecars/restart_btn/main.mjs';
const app = 'agy-quick-restart';

function fixture(t) {
  const temp = realpathSync(tmpdir());
  const home = mkdtempSync(join(temp, 'agy sync '));
  t.after(() => {
    const path = realpathSync(home);
    assert.equal(dirname(path), temp);
    assert.ok(basename(path).startsWith('agy sync '));
    rmSync(path, { recursive: true, force: true });
  });
  const cwd = join(home, 'working copy'), remote = join(home, 'test origin');
  const live = join(home, '.gemini', 'config', 'plugins', app);
  const state = join(cwd, '.git', 'agy-sync');
  const env = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1' };
  // Exercise the Windows launcher case where only an absolute Node path works.
  if (process.platform === 'win32') {
    const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH');
    env[pathKey] = env[pathKey].split(delimiter).filter(dir =>
      resolve(dir).toLowerCase() !== dirname(process.execPath).toLowerCase()).join(delimiter);
  }
  for (const key of Object.keys(env)) {
    if (/^(GIT_(DIR|WORK_TREE|INDEX_FILE|CONFIG_COUNT|CONFIG_GLOBAL)|NODE_TEST_CONTEXT)$/.test(key)) delete env[key];
  }
  const git = (...args) => execFileSync('git', args, { cwd, env, windowsHide: true }).toString().trim();
  function put(path, data, base = cwd) {
    const dest = join(base, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
  }
  const run = (...args) => {
    const proc = spawnSync(process.execPath, ['scripts/sync.mjs', ...args], {
      cwd, env, encoding: 'utf8', windowsHide: true, timeout: 45000,
    });
    if (proc.error) throw proc.error;
    return { code: proc.status, output: proc.stdout + proc.stderr };
  };
  // Ensure both Git and the plugin installer are confined to the test home.
  const probe = execFileSync(process.execPath, ['-p', "require('os').homedir()"], { env, windowsHide: true });
  assert.equal(realpathSync(probe.toString().trim()), home);
  mkdirSync(join(cwd, 'scripts'), { recursive: true });
  for (const name of ['sync.mjs', 'install.mjs']) {
    copyFileSync(resolve(import.meta.dirname, '../scripts', name), join(cwd, 'scripts', name));
  }
  const meta = { name: app, version: '1.0.0' };
  put('plugin.json', JSON.stringify(meta));
  put('package.json', JSON.stringify({ ...meta, scripts: { check: 'node --check ' + file } }));
  put('CHANGELOG.md', '# Changes\n\n## 1.0.0\n');
  put('sidecars/restart_btn/sidecar.json', '{}');
  put(file, 'export const version = 1;\n');
  put(file, 'export const version = 1;\n', live);
  put('personal.txt', 'keep', live);
  put('test/basic.test.mjs', 'import "node:test";\n');
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-qm', 'initial');
  git('clone', '-q', '.', remote);
  git('remote', 'add', 'origin', remote);
  git('-C', remote, 'config', 'receive.denyCurrentBranch', 'updateInstead');
  return { cwd, live, state, put, run, git, remote };
}

test('invalid code, unreviewed files and local install edits stop before publishing', (t) => {
  const { git, live, run, put, remote } = fixture(t);
  const old = git('rev-parse', 'HEAD');
  put(file, 'export const broken = ;');
  assert.match(run('--publish', 'Bad draft').output, /Review unstaged/);
  git('add', file);
  const invalid = run('--publish', 'Invalid code');
  assert.notEqual(invalid.code, 0);
  assert.match(invalid.output, /SyntaxError/);
  assert.equal(readFileSync(join(live, file), 'utf8'), 'export const version = 1;\n');
  put(file, 'export const version = 2;\n');
  git('add', file);
  put(file, 'local change', live);
  assert.match(run('--publish', 'Conflict').output, /Local plugin edits detected/);
  assert.equal(readFileSync(join(live, file), 'utf8'), 'local change');
  assert.equal(git('rev-parse', 'HEAD'), old);
  assert.equal(git('-C', remote, 'rev-parse', 'HEAD'), old);
});

test('interrupted push resumes once, backs up managed files and preserves other files', (t) => {
  const { git, live, run, put, state, remote } = fixture(t);
  const old = git('rev-parse', 'HEAD');
  put(file, 'export const version = 2;\n');
  git('add', file);
  git('-C', remote, 'config', 'receive.denyCurrentBranch', 'refuse');
  const blocked = run('--publish', '测试更新 $&');
  assert.notEqual(blocked.code, 0);
  assert.match(blocked.output, /--resume/);
  const commit = git('rev-parse', 'HEAD');
  assert.notEqual(commit, old);
  assert.equal(git('-C', remote, 'rev-parse', 'HEAD'), old);
  assert.equal(readFileSync(join(live, file), 'utf8'), 'export const version = 1;\n');
  assert.equal(existsSync(join(state, 'installed')), false);
  git('-C', remote, 'config', 'receive.denyCurrentBranch', 'updateInstead');
  const result = run('--resume');
  assert.equal(result.code, 0, result.output);
  assert.equal(git('-C', remote, 'rev-parse', 'HEAD'), commit);
  assert.equal(git('rev-parse', 'HEAD'), commit);
  assert.equal(readFileSync(join(live, 'CHANGELOG.md'), 'utf8').split('测试更新 $&').length, 2);
  assert.equal(readFileSync(join(live, file), 'utf8'), 'export const version = 2;\n');
  assert.equal(readFileSync(join(live, 'personal.txt'), 'utf8'), 'keep');
  const backup = join(state, 'backups');
  const [folder] = readdirSync(backup);
  assert.equal(readFileSync(join(backup, folder, file), 'utf8'), 'export const version = 1;\n');
  assert.equal(readFileSync(join(state, 'installed'), 'utf8').trim(), commit);
});
