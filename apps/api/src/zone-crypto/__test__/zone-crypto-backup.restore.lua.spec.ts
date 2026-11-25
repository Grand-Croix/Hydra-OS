import { randomBytes, randomUUID } from 'node:crypto';

import { zoneCryptoBootstrapLockRedisKey, zoneCryptoCacheRedisKey } from '@repo/hub-zctrl-protocol';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.unmock('ioredis');

import Redis from 'ioredis';

import { RESTORE_IF_ABSENT_LUA } from '../zone-crypto-backup.service';

const testRedisUrl = process.env.API_TEST_REDIS_URL ?? '';
const BLOB = randomBytes(300).toString('base64');
const OTHER_BLOB = randomBytes(300).toString('base64');

describe.runIf(testRedisUrl !== '')('RESTORE_IF_ABSENT_LUA on a real Redis', () => {
  const written: string[] = [];
  let redis: Redis;

  beforeAll(async () => {
    redis = new Redis(testRedisUrl, {
      lazyConnect: true,
      connectTimeout: 2_000,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    await redis.connect();
  });

  afterEach(async () => {
    if (written.length > 0) await redis.del(...written.splice(0));
  });

  afterAll(() => {
    redis.disconnect();
  });

  function zoneKeys(): { cache: string; lock: string } {
    const zoneId = randomUUID();
    const cache = zoneCryptoCacheRedisKey(zoneId);
    const lock = zoneCryptoBootstrapLockRedisKey(zoneId);
    written.push(cache, lock);
    return { cache, lock };
  }

  const restore = (cache: string, lock: string, blob: string): Promise<unknown> =>
    redis.eval(RESTORE_IF_ABSENT_LUA, 2, cache, lock, blob);

  it('sets the value with no TTL and returns 1 when neither the cache nor the lock exists', async () => {
    const { cache, lock } = zoneKeys();

    expect(await restore(cache, lock, BLOB)).toBe(1);

    expect(await redis.get(cache)).toBe(BLOB);
    expect(await redis.ttl(cache)).toBe(-1);
    expect(await redis.exists(lock)).toBe(0);
  });

  it('returns 0 and leaves the value and its TTL alone when the cache key exists', async () => {
    const { cache, lock } = zoneKeys();
    await redis.set(cache, OTHER_BLOB, 'EX', 300);

    expect(await restore(cache, lock, BLOB)).toBe(0);

    expect(await redis.get(cache)).toBe(OTHER_BLOB);
    const ttl = await redis.ttl(cache);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(300);
  });

  it('returns 0 and writes nothing while the bootstrap lock is held', async () => {
    const { cache, lock } = zoneKeys();
    await redis.set(lock, 'bridge-lock-token', 'EX', 600);

    expect(await restore(cache, lock, BLOB)).toBe(0);

    expect(await redis.exists(cache)).toBe(0);
    expect(await redis.get(lock)).toBe('bridge-lock-token');
  });

  it('returns 0 while the lock is held even when the cache key also exists', async () => {
    const { cache, lock } = zoneKeys();
    await redis.set(cache, OTHER_BLOB);
    await redis.set(lock, 'bridge-lock-token', 'EX', 600);

    expect(await restore(cache, lock, BLOB)).toBe(0);

    expect(await redis.get(cache)).toBe(OTHER_BLOB);
  });

  it('answers exactly 1 then 0 when the same zone is restored twice', async () => {
    const { cache, lock } = zoneKeys();

    const results = [await restore(cache, lock, BLOB), await restore(cache, lock, OTHER_BLOB)];

    expect(results).toStrictEqual([1, 0]);
    expect(await redis.get(cache)).toBe(BLOB);
    expect(await redis.ttl(cache)).toBe(-1);
  });

  it('restores into exactly one of two concurrent callers', async () => {
    const { cache, lock } = zoneKeys();
    const second = new Redis(testRedisUrl, { maxRetriesPerRequest: 0, retryStrategy: () => null });

    try {
      const results = await Promise.all([
        restore(cache, lock, BLOB),
        second.eval(RESTORE_IF_ABSENT_LUA, 2, cache, lock, OTHER_BLOB),
      ]);

      expect(results.filter((result) => result === 1)).toHaveLength(1);
      expect(results.filter((result) => result === 0)).toHaveLength(1);
      expect([BLOB, OTHER_BLOB]).toContain(await redis.get(cache));
    } finally {
      second.disconnect();
    }
  });
});
