import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readRegistryHashes,
  REGISTRY_HASHES_TTL_MS,
  RegistryUnavailableError,
  requireRegistryHashes,
  resetRegistryHashesForTests,
} from '../registry-hashes';

const A = { instance_id: 'zctrl-a', interfaces_json: '[]' };
const B = { instance_id: 'zctrl-b', interfaces_json: '[]' };

function fakeRedis(hashes: Record<string, Record<string, string>>) {
  return {
    scan: vi.fn(async () => Object.keys(hashes)),
    hgetall: vi.fn(async (key: string) => hashes[key] ?? {}),
  };
}

describe('readRegistryHashes', () => {
  let time = 0;
  const now = () => time;

  beforeEach(() => {
    time = 1_000_000;
    resetRegistryHashesForTests();
  });

  it('returns the hashes in sorted key order and drops empty ones', async () => {
    const redis = fakeRedis({ 'bridge:instance:b': B, 'bridge:instance:a': A, 'bridge:instance:c': {} });
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [A, B] });
    expect(redis.scan).toHaveBeenCalledWith('bridge:instance:*', '');
  });

  it('reads one time inside the lifetime and again after it', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A });
    await readRegistryHashes(redis, '', now);
    time += REGISTRY_HASHES_TTL_MS - 1;
    await readRegistryHashes(redis, '', now);
    expect(redis.scan).toHaveBeenCalledTimes(1);
    time += 1;
    await readRegistryHashes(redis, '', now);
    expect(redis.scan).toHaveBeenCalledTimes(2);
  });

  it('joins concurrent callers into one read', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A });
    const [first, second] = await Promise.all([readRegistryHashes(redis, '', now), readRegistryHashes(redis, '', now)]);
    expect(redis.scan).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('reports an empty registry as ok', async () => {
    expect(await readRegistryHashes(fakeRedis({}), '', now)).toEqual({ ok: true, hashes: [] });
  });

  it('reports a failure when no good value exists', async () => {
    const redis = fakeRedis({});
    redis.scan.mockRejectedValueOnce(new Error('down'));
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: false });
  });

  it('serves the last good value after a failed read while it is younger than the registry ttl', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A });
    await readRegistryHashes(redis, '', now);
    time += 119_000;
    redis.scan.mockRejectedValueOnce(new Error('down'));
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [A] });
  });

  it('reports a failure when the last good value is older than the registry ttl', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A });
    await readRegistryHashes(redis, '', now);
    time += 121_000;
    redis.scan.mockRejectedValueOnce(new Error('down'));
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: false });
  });

  it('skips a key whose HGETALL fails and returns the readable ones', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A, 'bridge:instance:b': B });
    redis.hgetall.mockRejectedValueOnce(new Error('WRONGTYPE'));
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [B] });
  });

  it('does not cache a partial registry', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A, 'bridge:instance:b': B });
    redis.hgetall.mockRejectedValueOnce(new Error('down'));
    await readRegistryHashes(redis, '', now);
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [A, B] });
    expect(redis.scan).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good value when a later read is partial', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A, 'bridge:instance:b': B });
    await readRegistryHashes(redis, '', now);
    time += REGISTRY_HASHES_TTL_MS;
    redis.hgetall.mockRejectedValueOnce(new Error('down'));
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [B] });
    redis.scan.mockRejectedValueOnce(new Error('down'));
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [A, B] });
  });

  it('tries again in the next call after a failed read', async () => {
    const redis = fakeRedis({ 'bridge:instance:a': A });
    redis.scan.mockRejectedValueOnce(new Error('down'));
    await readRegistryHashes(redis, '', now);
    expect(await readRegistryHashes(redis, '', now)).toEqual({ ok: true, hashes: [A] });
  });
});

describe('requireRegistryHashes', () => {
  beforeEach(() => {
    resetRegistryHashesForTests();
  });

  it('returns the hashes of a readable registry', async () => {
    expect(await requireRegistryHashes(fakeRedis({ 'bridge:instance:a': A }))).toEqual([A]);
  });

  it('throws RegistryUnavailableError when the registry is not readable', async () => {
    const redis = fakeRedis({});
    redis.scan.mockRejectedValueOnce(new Error('down'));
    await expect(requireRegistryHashes(redis)).rejects.toBeInstanceOf(RegistryUnavailableError);
  });
});
