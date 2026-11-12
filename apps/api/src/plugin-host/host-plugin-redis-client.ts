import type { PluginRedisClient } from '@hydrahost/plugin-sdk';

type RawRedis = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<unknown>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number, condition: 'NX'): Promise<string | null>;
  del(key: string): Promise<number>;
};

export function createNamespacedRedisClient(raw: RawRedis, pluginId: string): PluginRedisClient {
  const prefix = `plugin:${pluginId}:`;
  return {
    get: (key) => raw.get(`${prefix}${key}`),
    async set(key, value, ttlSeconds) {
      await raw.set(`${prefix}${key}`, value, 'EX', ttlSeconds);
    },
    async setIfAbsent(key, value, ttlSeconds) {
      return (await raw.set(`${prefix}${key}`, value, 'EX', ttlSeconds, 'NX')) === 'OK';
    },
    async del(key) {
      await raw.del(`${prefix}${key}`);
    },
  };
}
