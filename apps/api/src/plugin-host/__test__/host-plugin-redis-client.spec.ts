import { describe, expect, it, vi } from 'vitest';

import { createNamespacedRedisClient, DELETE_IF_VALUE_LUA, EXTEND_IF_VALUE_LUA } from '../host-plugin-redis-client';

function makeRaw() {
  return {
    get: vi.fn().mockResolvedValue('value'),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    eval: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
  };
}

function makeStatefulRaw() {
  const store = new Map<string, string>();
  const ttls = new Map<string, number>();
  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, ...options: Array<string | number>) => {
      if (options.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    eval: vi.fn(async (script: string, _numkeys: number, key: string, ...args: (string | number)[]) => {
      if (store.get(key) !== args[0]) return 0;
      if (script === EXTEND_IF_VALUE_LUA) ttls.set(key, Number(args[1]));
      else if (script === DELETE_IF_VALUE_LUA) store.delete(key);
      else throw new Error('unknown script');
      return 1;
    }),
    expire: vi.fn(async (key: string, ttlSeconds: number) => {
      if (!store.has(key)) return 0;
      ttls.set(key, ttlSeconds);
      return 1;
    }),
    ttls,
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

  it('exposes get, set, setIfAbsent, del, extendIfValue, deleteIfValue and expire', () => {
    const client = createNamespacedRedisClient(makeRaw(), 'demo');
    expect(Object.keys(client).sort()).toEqual([
      'del',
      'deleteIfValue',
      'expire',
      'extendIfValue',
      'get',
      'set',
      'setIfAbsent',
    ]);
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

  it('runs extendIfValue and deleteIfValue as compare-token scripts on the namespaced key', async () => {
    const raw = makeRaw();
    const client = createNamespacedRedisClient(raw, 'rediscloud-zone-acl');

    await client.extendIfValue('run-lock:zone-acl', 'token-1', 120);
    await client.deleteIfValue('run-lock:zone-acl', 'token-1');

    expect(raw.eval.mock.calls).toEqual([
      [EXTEND_IF_VALUE_LUA, 1, 'plugin:rediscloud-zone-acl:run-lock:zone-acl', 'token-1', 120],
      [DELETE_IF_VALUE_LUA, 1, 'plugin:rediscloud-zone-acl:run-lock:zone-acl', 'token-1'],
    ]);
  });

  it('extends with EXPIRE and deletes with DEL only while the key holds the token', () => {
    expect(EXTEND_IF_VALUE_LUA).toBe(
      '\nif redis.call("GET", KEYS[1]) == ARGV[1] then\n  return redis.call("EXPIRE", KEYS[1], ARGV[2])\nend\nreturn 0\n',
    );
    expect(DELETE_IF_VALUE_LUA).toBe(
      '\nif redis.call("GET", KEYS[1]) == ARGV[1] then\n  return redis.call("DEL", KEYS[1])\nend\nreturn 0\n',
    );
  });

  it('extends and frees only the key its own token still holds', async () => {
    const raw = makeStatefulRaw();
    const client = createNamespacedRedisClient(raw, 'rediscloud-zone-acl');

    await client.setIfAbsent('run-lock:zone-acl', 'token-1', 60);
    await expect(client.extendIfValue('run-lock:zone-acl', 'token-1', 60)).resolves.toBe(true);
    await expect(client.deleteIfValue('run-lock:zone-acl', 'token-2')).resolves.toBe(false);
    await expect(client.deleteIfValue('run-lock:zone-acl', 'token-1')).resolves.toBe(true);
    await expect(client.extendIfValue('run-lock:zone-acl', 'token-1', 60)).resolves.toBe(false);
    await expect(client.expire('run-lock:zone-acl', 60)).resolves.toBe(false);
  });

  it('expires a namespaced key only while it exists', async () => {
    const raw = makeStatefulRaw();
    const client = createNamespacedRedisClient(raw, 'rediscloud-zone-acl');

    await expect(client.expire('run-lock:zone-acl', 60)).resolves.toBe(false);

    await client.set('run-lock:zone-acl', '1', 60);
    await expect(client.expire('run-lock:zone-acl', 120)).resolves.toBe(true);
    expect(raw.expire).toHaveBeenCalledWith('plugin:rediscloud-zone-acl:run-lock:zone-acl', 120);
    expect(raw.ttls.get('plugin:rediscloud-zone-acl:run-lock:zone-acl')).toBe(120);
  });
});
