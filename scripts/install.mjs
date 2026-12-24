import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const entry = 'sidecars/restart_btn/main.mjs';
const managed = /^(?:assets\/|sidecars\/|(?:plugin\.json|package\.json|LICENSE|README(?:\.en)?\.md|CHANGELOG\.md)$)/;

function read(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw new Error('Expected a regular file at ' + path);
  return readFileSync(path);
}

function same(a, b) {
  return a === b || (a !== null && b !== null && a.equals(b));
}

// Keep temporary files on the same volume as the destination.
function replace(path, data) {
  if (data === null) return unlinkSync(path);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, data, { flag: 'wx' });
    renameSync(tmp, path);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}

function destination(root, name) {
  const target = resolve(root, name);
  if (!target.startsWith(root + sep) || name.includes('\\') || name.includes(':')) {
    throw new Error('Invalid plugin path ' + name);
  }
  for (let dir = dirname(target); ; dir = dirname(dir)) {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error('Unexpected link or file at ' + dir);
    if (dir === root) break;
  }
  return target;
}

// Compare three versions: last installed commit, current installation, new commit.
// Preserve files owned by the marketplace or by the user.
export function installationPlan({ git, root, before, after }) {
  if (existsSync(join(root, '.git'))) throw new Error('The install folder is itself a Git checkout');
  function tracked(tree) {
    const files = new Map();
    for (const line of git('ls-tree', '-r', '-z', tree).toString().split('\0')) {
      if (!line) continue;
      const tab = line.indexOf('\t');
      const info = line.slice(0, tab), name = line.slice(tab + 1);
      if (!managed.test(name)) continue;
      const [mode, type, oid] = info.split(' ');
      if (!/^100(644|755)$/.test(mode) || type !== 'blob') throw new Error('Invalid install file ' + name);
      files.set(name, oid);
    }
    return files;
  }
  const previous = tracked(before), next = tracked(after);
  for (const name of ['plugin.json', 'sidecars/restart_btn/sidecar.json', entry]) {
    if (!next.has(name)) throw new Error('Missing install file ' + name);
  }
  const changes = [];
  for (const name of new Set([...previous.keys(), ...next.keys()])) {
    const path = destination(root, name);
    const actual = read(path);
    const data = next.has(name) ? git('cat-file', 'blob', next.get(name)) : null;
    if (same(actual, data)) continue;
    if (actual && (!previous.has(name) || !same(actual, git('cat-file', 'blob', previous.get(name))))) {
      throw new Error('Local plugin edits detected. Compare before syncing: ' + path);
    }
    changes.push({ name, path, actual, data });
  }
  // Write the entry point last so its hot-reload sees the new dependencies.
  return changes.sort((a, b) => Number(a.name === entry) - Number(b.name === entry));
}

export function install(changes, state, commit) {
  const backup = join(state, 'backups', Date.now() + '-' + commit.slice(0, 10));
  for (const { name, actual } of changes) {
    if (actual !== null) replace(join(backup, name), actual);
  }
  if (changes.length) {
    replace(join(backup, 'changes.json'), JSON.stringify(changes.map(({ name, actual }) =>
      ({ name, existed: actual !== null })), null, 2));
    console.log('Backup:', backup);
  }
  const applied = [];
  try {
    for (const item of changes) {
      const { path, actual, data } = item;
      if (!same(read(path), actual)) throw new Error('Plugin changed during sync: ' + path);
      replace(path, data);
      applied.push(item);
      if (!same(read(path), data)) throw new Error('Install verification failed: ' + path);
    }
    replace(join(state, 'installed'), commit + '\n');
  } catch (error) {
    for (const { path, actual, data } of applied.reverse()) {
      if (same(read(path), data)) replace(path, actual);
    }
    throw error;
  }
  console.log('Verified installation at ' + commit + ' (' + changes.length + ' files changed)');
}
