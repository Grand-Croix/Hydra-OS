import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';

import { isRecord } from '@repo/utils';

const STALE_MS = 30_000;
const WAIT_MS = 10_000;

const taken = (error: unknown) => isRecord(error) && error.code === 'EEXIST';

// a lock older than STALE_MS is broken only once its holder is gone; EPERM means a live process of another user
function holderGone(lockPath: string): boolean {
  let text: string;
  try {
    text = readFileSync(lockPath, 'utf8');
  } catch {
    return false;
  }
  const pid = Number.parseInt(text.trim(), 10);
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return !(isRecord(error) && error.code === 'EPERM');
  }
}

// not StateDirLock: that holds a pid file for the process lifetime and never waits; this guards one short write
export async function withFileLock<T>(lockPath: string, work: () => T | Promise<T>): Promise<T> {
  const started = Date.now();
  for (;;) {
    try {
      const fd = openSync(lockPath, 'wx', 0o600);
      writeSync(fd, String(process.pid));
      closeSync(fd);
      break;
    } catch (error) {
      if (!taken(error)) throw error;
      const held = statSync(lockPath, { throwIfNoEntry: false });
      if (held === undefined) continue;
      if (Date.now() - held.mtimeMs > STALE_MS && holderGone(lockPath)) rmSync(lockPath, { force: true });
      else if (Date.now() - started > WAIT_MS) throw new Error(`the scenario library index is locked (${lockPath})`);
      else await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  try {
    return await work();
  } finally {
    rmSync(lockPath, { force: true });
  }
}
