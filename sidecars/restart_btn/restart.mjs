import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, readFile, readlink, rmdir, unlink, writeFile } from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const EXIT_MS = 20_000;
const READY_MS = 12_000;
export const RETRY_MS = EXIT_MS + 1000;
export const REQUEST_MS = READY_MS + 10_000;

// Require one unambiguous desktop instance. The sidecar runtime can be a
// standalone Node executable, so it is never a fallback for the application.
export async function posixTarget(platform, port, {
  list = async () => (await run('ps', ['-xww', '-o', 'pid=,args='], { timeout: 3000, maxBuffer: 4194304 })).stdout,
  executable = async (pid) => platform === 'linux'
    ? readlink('/proc/' + pid + '/exe')
    : (await run('ps', ['-ww', '-p', String(pid), '-o', 'comm='], { timeout: 2000 })).stdout.trim(),
  check = (path) => access(path, constants.X_OK),
} = {}) {
  const matches = [];
  for (const line of (await list()).split('\n')) {
    const row = line.match(/^\s*(\d+)\s+(.+)$/);
    if (!row || !/antigravity/i.test(row[2]) || /(?:^|\s)--type=/.test(row[2])) continue;
    const flags = row[2].match(/(?:^|\s)--remote-debugging-port=\d+(?=\s|$)/g);
    if (flags?.length !== 1) continue;
    const arg = flags[0].trim();
    if (arg !== '--remote-debugging-port=0' && arg !== '--remote-debugging-port=' + port) continue;
    const pid = Number(row[1]);
    if (!Number.isSafeInteger(pid) || pid <= 1) continue;
    const exe = await executable(pid);
    if (!posix.isAbsolute(exe) || posix.basename(exe).toLowerCase() !== 'antigravity') continue;
    if (platform === 'darwin' && !exe.endsWith('.app/Contents/MacOS/Antigravity')) continue;
    matches.push({ pid, exe, arg });
  }
  if (matches.length !== 1) throw new Error('Cannot identify a single Antigravity instance');
  await check(matches[0].exe);
  return matches[0];
}

async function launchHelper(port, dir) {
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden',
      '-ExecutionPolicy', 'Bypass',
      '-File', join(import.meta.dirname, 'relaunch.ps1'),
      '-Port', String(port), '-StateDir', dir, '-TimeoutMs', String(EXIT_MS),
    ], { timeout: 7000, windowsHide: true });
    return Number(stdout.trim());
  }
  if (process.platform !== 'linux' && process.platform !== 'darwin') throw new Error('Unsupported platform');
  const { pid, exe, arg } = await posixTarget(process.platform, port);
  const child = spawn('/bin/sh', [
    join(import.meta.dirname, 'relaunch.sh'), dir, String(pid), exe, arg,
    process.platform, String(EXIT_MS / 1000),
  ], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
  return child.pid;
}

// Only the helper we started can signal readiness for this attempt. No command
// files are generated. On cancellation the helper cannot find the "armed" flag.
export async function prepareHelper(port, {
  launch = launchHelper, root = tmpdir(), timeout = READY_MS,
} = {}) {
  const dir = await mkdtemp(join(root, 'agy-quick-restart-'));
  const armed = join(dir, 'armed');
  const failed = join(dir, 'failed');
  let ready;
  const cancel = async () => {
    for (const path of [armed, ready, failed]) {
      if (path) await unlink(path).catch(() => {});
    }
    await rmdir(dir).catch(() => {});
  };
  try {
    const deadline = Date.now() + timeout;
    const pid = await launch(port, dir);
    if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Relaunch helper did not start');
    ready = join(dir, 'ready-' + pid);
    while (!existsSync(ready)) {
      if (existsSync(failed)) throw new Error((await readFile(failed, 'utf8')).trim() || 'Helper failed');
      if (Date.now() >= deadline) throw new Error('Relaunch helper did not become ready');
      await sleep(75);
    }
    await writeFile(armed, '', { flag: 'wx' });
    return cancel;
  } catch (error) {
    await cancel();
    throw error;
  }
}

// Hold the lock through shutdown. If the user cancels a save dialog, or the
// app stays in the tray, the helper times out and the same sidecar can retry.
export function createRestarter({ identify, prepare = prepareHelper, close, retryMs = RETRY_MS }) {
  let attempt;
  async function start() {
    let cancel;
    try {
      const target = await identify();
      cancel = await prepare(target.port);
      await close(target);
      setTimeout(async () => {
        try { await cancel(); } finally { attempt = undefined; }
      }, retryMs).unref();
      return { ok: true };
    } catch (error) {
      try { await cancel?.(); } finally { attempt = undefined; }
      throw error;
    }
  }
  return async function restart() {
    if (attempt) {
      // A second window must see the same preparation error, not a false OK.
      await attempt;
      return { ok: true, alreadyRestarting: true };
    }
    attempt = start();
    return attempt;
  };
}
