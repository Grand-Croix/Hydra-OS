import type { PluginRedisClient } from '@hydrahost/plugin-sdk';
import { ConflictException, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_NETBIRD_LOCK_TIMING,
  groupLockKey,
  NetbirdLocks,
  type NetbirdLockTiming,
  zoneLockKey,
} from '../netbird-locks';
import { memoryRedis } from './plan-mode.harness';

const ZONE_A = '11111111-1111-4111-8111-111111111111';
const ZONE_B = '22222222-2222-4222-8222-222222222222';
const FAST: NetbirdLockTiming = { ttlSeconds: 60, waitMs: 1_000, pollMs: 1 };

function gate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = () => resolve();
  });
  return { opened, open: () => open() };
}

describe('NetbirdLocks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs a second holder of the same zone only after the first one ends', async () => {
    const locks = new NetbirdLocks(memoryRedis(), FAST);
    const first = gate();
    const order: string[] = [];

    const running = locks.withZone(ZONE_A, async () => {
      order.push('first start');
      await first.opened;
      order.push('first end');
    });
    const waiting = locks.withZone(ZONE_A, async () => {
      order.push('second');
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    first.open();
    await Promise.all([running, waiting]);

    expect(order).toEqual(['first start', 'first end', 'second']);
  });

  it('runs two zones at once', async () => {
    const locks = new NetbirdLocks(memoryRedis(), FAST);
    const first = gate();
    const order: string[] = [];

    const running = locks.withZone(ZONE_A, async () => {
      await first.opened;
      order.push('zone a');
    });
    await locks.withZone(ZONE_B, async () => {
      order.push('zone b');
    });
    first.open();
    await running;

    expect(order).toEqual(['zone b', 'zone a']);
  });

  it('throws 409 once the wait is over and never runs the work', async () => {
    const redis = memoryRedis();
    await redis.setIfAbsent(zoneLockKey(ZONE_A), 'another-run', 60);
    const locks = new NetbirdLocks(redis, { ...FAST, waitMs: 20 });
    const work = vi.fn(async () => 'done');

    await expect(locks.withZone(ZONE_A, work)).rejects.toThrow(ConflictException);
    expect(work).not.toHaveBeenCalled();
    expect(await redis.get(zoneLockKey(ZONE_A))).toBe('another-run');
  });

  it('releases the lock when the work throws', async () => {
    const redis = memoryRedis();
    const locks = new NetbirdLocks(redis, FAST);

    await expect(
      locks.withGroup('grp-bridges', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(await redis.get(groupLockKey('grp-bridges'))).toBeNull();
  });

  it('never deletes the lock another holder took after its own expired', async () => {
    const redis = memoryRedis();
    const locks = new NetbirdLocks(redis, FAST);

    await locks.withZone(ZONE_A, async () => {
      await redis.del(zoneLockKey(ZONE_A));
      await redis.setIfAbsent(zoneLockKey(ZONE_A), 'next-run', 60);
    });

    expect(await redis.get(zoneLockKey(ZONE_A))).toBe('next-run');
  });

  it('takes the lock with its ttl and returns the work result when the release fails', async () => {
    const store = memoryRedis();
    const setIfAbsent = vi.fn(store.setIfAbsent);
    const redis: PluginRedisClient = {
      ...store,
      setIfAbsent,
      get: async () => {
        throw new Error('redis down');
      },
    };
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const result = await new NetbirdLocks(redis).withZone(ZONE_A, async () => 'done');

    expect(result).toBe('done');
    expect(setIfAbsent).toHaveBeenCalledExactlyOnceWith(
      zoneLockKey(ZONE_A),
      expect.any(String),
      DEFAULT_NETBIRD_LOCK_TIMING.ttlSeconds,
    );
    expect(warn).toHaveBeenCalledWith(`Failed to release the NetBird lock of zone ${ZONE_A}: redis down`);
  });

  it('keeps zone and group keys apart', () => {
    expect(zoneLockKey('x')).toBe('run-lock:netbird-zone:x');
    expect(groupLockKey('x')).toBe('run-lock:netbird-group:x');
  });
});
