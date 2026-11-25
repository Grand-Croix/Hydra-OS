import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InitrdCachePurgeService, type InitrdCachePurgeRedis } from '../initrd-cache-purge.service';
import { resetInitrdConfigForTests } from '../initrd.config';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'initrd-purge-'));
});
afterEach(async () => {
  resetInitrdConfigForTests();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

function fakeRedis(keys: Record<string, string[]>): InitrdCachePurgeRedis & { deleted: string[] } {
  const deleted: string[] = [];
  return {
    deleted,
    scan: vi.fn(async (pattern: string) => keys[pattern] ?? []),
    delete: vi.fn(async (key: string) => {
      deleted.push(key);
      return 1;
    }),
  };
}

describe('InitrdCachePurgeService.purge', () => {
  it('deletes cached device and discovery layers but never the build locks', async () => {
    const redis = fakeRedis({
      'device:*:initrd:*': ['device:12:initrd:brokkr-discovery:latest-prod', 'device:12:initrd:brokkr-discovery:build'],
      'discovery:*:initrd:*': ['discovery:aa-bb:initrd:brokkr-discovery:latest-prod:bootstrap'],
    });

    const result = await new InitrdCachePurgeService(redis).purge(dir);

    expect(result.cacheKeys).toBe(2);
    expect(redis.deleted).toEqual([
      'device:12:initrd:brokkr-discovery:latest-prod',
      'discovery:aa-bb:initrd:brokkr-discovery:latest-prod:bootstrap',
    ]);
  });

  it('removes per-device layer files and leaves the standard images alone', async () => {
    for (const name of [
      'brokkr-discovery-12.img',
      'brokkr-discovery-aa-bb.img',
      'brokkr-live.img',
      'bridge-agent.img',
      'mtls.img',
    ]) {
      await writeFile(join(dir, name), 'x');
    }

    const result = await new InitrdCachePurgeService(fakeRedis({})).purge(dir);

    expect(result.files).toBe(2);
    expect((await readdir(dir)).sort()).toEqual(['bridge-agent.img', 'brokkr-live.img', 'mtls.img']);
  });

  it('still clears the files when the cache scan fails', async () => {
    await writeFile(join(dir, 'brokkr-discovery-12.img'), 'x');
    const redis: InitrdCachePurgeRedis = {
      scan: vi.fn(async () => {
        throw new Error('redis down');
      }),
      delete: vi.fn(async () => 1),
    };

    const result = await new InitrdCachePurgeService(redis).purge(dir);

    expect(result).toEqual({ cacheKeys: 0, files: 1 });
  });

  it('treats a missing builds directory as nothing to remove', async () => {
    const result = await new InitrdCachePurgeService(fakeRedis({})).purge(join(dir, 'absent'));

    expect(result.files).toBe(0);
  });
});

describe('InitrdCachePurgeService.onApplicationBootstrap', () => {
  it('purges the configured builds directory and never throws', async () => {
    vi.stubEnv('PERSISTENT_STORAGE_PATH', dir);
    resetInitrdConfigForTests();
    const redis = fakeRedis({ 'device:*:initrd:*': ['device:1:initrd:brokkr-discovery:v'] });

    await expect(new InitrdCachePurgeService(redis).onApplicationBootstrap()).resolves.toBeUndefined();

    expect(redis.deleted).toEqual(['device:1:initrd:brokkr-discovery:v']);
  });

  it('swallows a failing purge so startup continues', async () => {
    vi.stubEnv('PERSISTENT_STORAGE_PATH', dir);
    resetInitrdConfigForTests();
    const redis: InitrdCachePurgeRedis = {
      scan: vi.fn(async () => {
        throw new Error('redis down');
      }),
      delete: vi.fn(async () => 1),
    };

    await expect(new InitrdCachePurgeService(redis).onApplicationBootstrap()).resolves.toBeUndefined();
  });
});
