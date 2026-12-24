import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { install, installationPlan } from './install.mjs';

const cwd = resolve(import.meta.dirname, '..');
// Make the selected runtime available to package scripts even with no global node.
process.env.PATH = dirname(process.execPath) + delimiter + (process.env.PATH || '');
const options = { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
const git = (...args) => execFileSync('git', args, options);
const text = (...args) => git(...args).toString().trim();
const node = (...args) => execFileSync(process.execPath, args, { ...options, stdio: 'inherit' });
const plugin = 'agy-quick-restart';
const root = join(homedir(), '.gemini', 'config', 'plugins', plugin);
const read = (file) => readFileSync(join(cwd, file), 'utf8');
const [mode, note, ...extra] = process.argv.slice(2);

function check() {
  const pkg = JSON.parse(read('package.json'));
  const manifest = JSON.parse(read('plugin.json'));
  JSON.parse(read('sidecars/restart_btn/sidecar.json'));
  if (pkg.name !== plugin || manifest.name !== plugin || pkg.version !== manifest.version) {
    throw new Error('Check plugin and package names and versions');
  }
  node('--run', 'check');
  node('--test');
}

function checkTree(publishing) {
  if (text('branch', '--show-current') !== 'main') throw new Error('Run from main');
  if (text('diff', '--name-only') || text('ls-files', '--others', '--exclude-standard')) {
    throw new Error('Review unstaged and untracked files first. Stage only the intended changes.');
  }
  const staged = text('diff', '--cached', '--name-only');
  if (Boolean(staged) !== publishing) {
    throw new Error(publishing ? 'Stage the files to publish first' : 'Resume requires a clean working tree');
  }
  git('diff', '--cached', '--check');
  return text('write-tree');
}

function remoteHead() {
  return text('ls-remote', '--exit-code', 'origin', 'refs/heads/main').split(/\s/)[0];
}

function logChange(message) {
  const path = join(cwd, 'CHANGELOG.md');
  const heading = '## 未发布 · Unreleased';
  const log = read('CHANGELOG.md');
  const eol = log.includes('\r\n') ? '\r\n' : '\n';
  const line = '- ' + message;
  const section = log.split(heading)[1]?.split(/\r?\n## /)[0];
  if (section?.split(/\r?\n/).includes(line)) return;
  const at = section === undefined ? log.search(/^## /m) : log.indexOf(heading) + heading.length;
  if (at < 0) throw new Error('Missing changelog heading');
  const rest = log.slice(at).replace(/^(?:\r?\n)*/, '');
  const updated = log.slice(0, at) + (section === undefined ? heading : '') + eol + eol +
    line + eol + (rest.startsWith('- ') ? '' : eol) + rest;
  writeFileSync(path, updated);
  git('add', '--', 'CHANGELOG.md');
}

function sync(state) {
  const publishing = mode === '--publish';
  const initial = text('rev-parse', 'HEAD');
  const tree = checkTree(publishing);
  if (text('remote', 'get-url', 'origin') !== text('remote', 'get-url', '--push', 'origin')) {
    throw new Error('Verify that origin uses the same repository for reading and pushing.');
  }
  const remote = remoteHead();
  if (remote !== initial && (publishing || text('show', '-s', '--format=%P', initial) !== remote ||
      !text('show', '-s', '--format=%B', initial).endsWith('AGY-Sync: 1'))) {
    throw new Error('Local main differs from origin/main. Reconcile the history before publishing.');
  }

  const marker = join(state, 'installed');
  const before = existsSync(marker) ? readFileSync(marker, 'utf8').trim()
    : publishing ? initial : text('rev-parse', 'HEAD^');
  if (!/^[a-f0-9]{40,64}$/.test(before)) throw new Error('Invalid installation record');
  const plan = (after) => installationPlan({ git, root, before, after });
  plan(tree);
  check();
  if (checkTree(publishing) !== tree || text('rev-parse', 'HEAD') !== initial) {
    throw new Error('Source changed during validation. Review it and run again.');
  }
  if (publishing) {
    logChange(note);
    git('diff', '--cached', '--check');
    const tested = text('write-tree');
    if (text('diff', '--name-only', tree, tested, '--', '.', ':(exclude)CHANGELOG.md')) {
      throw new Error('Staged files changed during sync');
    }
    git('commit', '-m', note, '-m', 'AGY-Sync: 1');
    if (text('rev-parse', 'HEAD^{tree}') !== tested) throw new Error('Commit differs from the checked files');
  }
  const commit = text('rev-parse', 'HEAD');
  checkTree(false);
  if (commit !== remote) {
    console.log('Pushing ' + commit + '. If interrupted, use --resume.');
    git('push', 'origin', commit + ':refs/heads/main');
  }
  if (remoteHead() !== commit) throw new Error('Remote verification failed. Local plugin left unchanged.');
  if (text('rev-parse', 'HEAD') !== commit || checkTree(false) !== text('rev-parse', commit + '^{tree}')) {
    throw new Error('Checkout changed after push. Local plugin left unchanged.');
  }
  console.log('Verified origin/main:', commit);
  install(plan(commit), state, commit);
}

function main() {
  if (!mode) return check();
  if (extra.length || !((mode === '--publish' && note?.trim() && !/[\r\n]/.test(note)) ||
      (mode === '--resume' && note === undefined))) {
    throw new Error('Usage: node scripts/sync.mjs [--publish "change summary" | --resume]');
  }
  const state = join(text('rev-parse', '--path-format=absolute', '--git-common-dir'), 'agy-sync');
  mkdirSync(state, { recursive: true });
  const lock = join(state, 'sync.lock');
  const fd = openSync(lock, 'wx');
  try {
    writeFileSync(fd, String(process.pid));
    sync(state);
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

try { main(); } catch (error) {
  console.error('[agy-sync]', error.message);
  process.exitCode = 1;
}
