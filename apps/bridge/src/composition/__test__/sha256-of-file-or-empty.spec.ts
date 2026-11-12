import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sha256OfFileOrEmpty } from '../grpc-server-factory.js';

function sha256Hex(bytes: string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('sha256OfFileOrEmpty', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sha256-of-file-or-empty-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('re-hashes on every call so a replaced bundle is observed immediately', async () => {
    const bundle = join(dir, 'brokkr-agent.tar.gz');
    await writeFile(bundle, 'hello world');
    const first = await sha256OfFileOrEmpty(bundle);
    await writeFile(bundle, 'different');
    const second = await sha256OfFileOrEmpty(bundle);

    expect(first).toBe(sha256Hex('hello world'));
    expect(second).toBe(sha256Hex('different'));
    expect(second).not.toBe(first);
  });

  it('returns an empty string for a missing unit file so the agent skips the unit swap', async () => {
    await expect(sha256OfFileOrEmpty(join(dir, 'brokkr-agent.service'))).resolves.toBe('');
  });

  it('hashes a present unit file', async () => {
    const unit = join(dir, 'brokkr-agent.service');
    const bytes = '[Unit]\nDescription=...\n';
    await writeFile(unit, bytes);

    await expect(sha256OfFileOrEmpty(unit)).resolves.toBe(sha256Hex(bytes));
  });

  it('rethrows read errors other than a missing file', async () => {
    await expect(sha256OfFileOrEmpty(dir)).rejects.toMatchObject({ code: 'EISDIR' });
  });
});
