import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

if (process.platform === 'win32') {
  test('Windows verifies WMI, the executable, shortcut target and exact debug argument', () => {
    execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden',
      '-File', join(import.meta.dirname, 'windows.ps1'),
    ], { windowsHide: true, timeout: 10000 });
  });
} else {
  test('POSIX watcher times out or cancels without relaunching and waits for normal exit', () => {
    execFileSync('/bin/sh', [join(import.meta.dirname, 'watcher.sh')], { timeout: 15000 });
  });
}
