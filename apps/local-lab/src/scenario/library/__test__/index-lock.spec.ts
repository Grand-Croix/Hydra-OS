import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { withFileLock } from '../index-lock';

describe('withFileLock', () => {
  it('runs two holders one after the other', async () => {
    const lock = join(mkdtempSync(join(tmpdir(), 'lock-')), 'index.lock');
    const order: string[] = [];
    const hold = (name: string) =>
      withFileLock(lock, async () => {
        order.push(`${name}:in`);
        await new Promise((r) => setTimeout(r, 30));
        order.push(`${name}:out`);
      });
    await Promise.all([hold('a'), hold('b')]);
    expect(order).toEqual(['a:in', 'a:out', 'b:in', 'b:out']);
  });

  it('keeps a stale lock while the process that holds it is alive', async () => {
    const lock = join(mkdtempSync(join(tmpdir(), 'lock-')), 'index.lock');
    writeFileSync(lock, String(process.pid));
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    let ran = false;
    const pending = withFileLock(lock, () => {
      ran = true;
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(ran).toBe(false);
    expect(readFileSync(lock, 'utf8')).toBe(String(process.pid));
    rmSync(lock);
    await pending;
    expect(ran).toBe(true);
  });

  it('breaks a stale lock', async () => {
    const lock = join(mkdtempSync(join(tmpdir(), 'lock-')), 'index.lock');
    writeFileSync(lock, '999999');
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    await expect(withFileLock(lock, () => 'done')).resolves.toBe('done');
  });
});
