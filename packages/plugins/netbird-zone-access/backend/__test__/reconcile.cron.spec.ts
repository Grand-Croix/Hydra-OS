// two ReconcileCron instances share one in-memory key store, standing in for two hub replicas on one Redis;
// clearing the store stands in for the key's TTL expiring.
import type { PluginRedisClient } from '@hydrahost/plugin-sdk';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReconcileCron } from '../reconcile.cron';

function redisOver(store: Map<string, string>): PluginRedisClient {
  return {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => {
      store.set(key, value);
    },
    setIfAbsent: async (key, value) => {
      if (store.has(key)) return false;
      store.set(key, value);
      return true;
    },
    del: async (key) => {
      store.delete(key);
    },
  };
}

function twoReplicas() {
  const store = new Map<string, string>();
  const reconcileAll = vi.fn(async () => []);
  const cleanup = vi.fn(async () => undefined);
  const first = new ReconcileCron({ reconcileAll }, { cleanup }, redisOver(store));
  const second = new ReconcileCron({ reconcileAll }, { cleanup }, redisOver(store));
  return { store, reconcileAll, cleanup, first, second };
}

describe('ReconcileCron on two hub replicas', () => {
  afterEach(() => vi.restoreAllMocks());

  it('runs reconcile-all once per tick when the second replica ticks after the first run ends', async () => {
    const { reconcileAll, first, second } = twoReplicas();

    await first.reconcileAll();
    await second.reconcileAll();

    expect(reconcileAll).toHaveBeenCalledTimes(1);
  });

  it('runs grant cleanup once per tick when the second replica ticks after the first run ends', async () => {
    const { cleanup, first, second } = twoReplicas();

    await first.cleanupGrants();
    await second.cleanupGrants();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('runs again on the next tick after the key expires', async () => {
    const { store, reconcileAll, cleanup, first } = twoReplicas();

    await first.reconcileAll();
    await first.cleanupGrants();
    store.clear();
    await first.reconcileAll();
    await first.cleanupGrants();

    expect(reconcileAll).toHaveBeenCalledTimes(2);
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('holds each key for a ttl below its cron interval', async () => {
    const redis = redisOver(new Map());
    const setIfAbsent = vi.spyOn(redis, 'setIfAbsent');
    const cron = new ReconcileCron(
      { reconcileAll: vi.fn(async () => []) },
      { cleanup: vi.fn(async () => undefined) },
      redis,
    );

    await cron.reconcileAll();
    await cron.cleanupGrants();

    expect(setIfAbsent.mock.calls).toEqual([
      ['cron-lock:netbird-reconcile-all', '1', 79_200],
      ['cron-lock:netbird-grant-cleanup', '1', 540],
    ]);
  });

  it('skips the run and logs when the key cannot be taken', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const reconcileAll = vi.fn(async () => []);
    const redis: PluginRedisClient = {
      ...redisOver(new Map()),
      setIfAbsent: async () => {
        throw new Error('redis unreachable');
      },
    };
    const cron = new ReconcileCron({ reconcileAll }, { cleanup: vi.fn(async () => undefined) }, redis);

    await expect(cron.reconcileAll()).resolves.toBeUndefined();

    expect(reconcileAll).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('NetBird reconcile-all failed: redis unreachable');
  });

  it('stays fail-soft and logs when the run throws', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const reconcileAll = vi.fn(async () => {
      throw new Error('netbird unreachable');
    });
    const cron = new ReconcileCron({ reconcileAll }, { cleanup: vi.fn(async () => undefined) }, redisOver(new Map()));

    await expect(cron.reconcileAll()).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith('NetBird reconcile-all failed: netbird unreachable');
  });
});
