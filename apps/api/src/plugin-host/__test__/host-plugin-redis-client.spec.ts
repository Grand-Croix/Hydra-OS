import { describe, expect, it, vi } from 'vitest';

import { createNamespacedRedisClient } from '../host-plugin-redis-client';

function makeRaw() {
  return {
    get: vi.fn().mockResolvedValue('value'),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
  };
}

function makeStatefulRaw() {
  const store = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, ...options: Array<string | number>) => {
      if (options.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
  };
}

describe('createNamespacedRedisClient', () => {
  it('prefixes get and set with the plugin namespace', async () => {
    const raw = makeRaw();
    const client = createNamespacedRedisClient(raw, 'device-monitoring');

    await client.get('api-key-identity:abc');
    await client.set('api-key-identity:abc', '{}', 300);

    expect(raw.get).toHaveBeenCalledWith('plugin:device-monitoring:api-key-identity:abc');
    expect(raw.set).toHaveBeenCalledWith('plugin:device-monitoring:api-key-identity:abc', '{}', 'EX', 300);
  });

  it('exposes only get, set, setIfAbsent and del', () => {
    const client = createNamespacedRedisClient(makeRaw(), 'demo');
    expect(Object.keys(client).sort()).toEqual(['del', 'get', 'set', 'setIfAbsent']);
  });

  it('sends SET with EX and NX, and DEL, under the plugin namespace', async () => {
    const raw = makeRaw();
    const client = createNamespacedRedisClient(raw, 'netbird-zone-access');

    await client.setIfAbsent('cron-lock:reconcile', '1', 540);
    await client.del('cron-lock:reconcile');

    expect(raw.set).toHaveBeenCalledWith('plugin:netbird-zone-access:cron-lock:reconcile', '1', 'EX', 540, 'NX');
    expect(raw.del).toHaveBeenCalledWith('plugin:netbird-zone-access:cron-lock:reconcile');
  });

  it('returns false for a second setIfAbsent on a held key and true again after del', async () => {
    const client = createNamespacedRedisClient(makeStatefulRaw(), 'netbird-zone-access');

    await expect(client.setIfAbsent('cron-lock:reconcile', '1', 60)).resolves.toBe(true);
    await expect(client.setIfAbsent('cron-lock:reconcile', '1', 60)).resolves.toBe(false);
    await client.del('cron-lock:reconcile');
    await expect(client.setIfAbsent('cron-lock:reconcile', '1', 60)).resolves.toBe(true);
  });

  it('keeps one plugin from taking or freeing the lock of another plugin', async () => {
    const raw = makeStatefulRaw();
    const netbird = createNamespacedRedisClient(raw, 'netbird-zone-access');
    const rediscloud = createNamespacedRedisClient(raw, 'rediscloud-zone-acl');

    await netbird.setIfAbsent('cron-lock:reconcile', '1', 60);
    await rediscloud.del('cron-lock:reconcile');

    await expect(rediscloud.setIfAbsent('cron-lock:reconcile', '1', 60)).resolves.toBe(true);
    await expect(netbird.setIfAbsent('cron-lock:reconcile', '1', 60)).resolves.toBe(false);
  });
});
