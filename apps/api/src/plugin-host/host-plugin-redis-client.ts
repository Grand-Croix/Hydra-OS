import type { PluginRedisClient } from '@hydrahost/plugin-sdk';

type RawRedis = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<unknown>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number, condition: 'NX'): Promise<string | null>;
  del(key: string): Promise<number>;
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
  expire(key: string, ttlSeconds: number): Promise<number>;
};

export const EXTEND_IF_VALUE_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("EXPIRE", KEYS[1], ARGV[2])
end
return 0
`;

export const DELETE_IF_VALUE_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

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
    async extendIfValue(key, value, ttlSeconds) {
      return (await raw.eval(EXTEND_IF_VALUE_LUA, 1, `${prefix}${key}`, value, ttlSeconds)) === 1;
    },
    async deleteIfValue(key, value) {
      return (await raw.eval(DELETE_IF_VALUE_LUA, 1, `${prefix}${key}`, value)) === 1;
    },
    async expire(key, ttlSeconds) {
      return (await raw.expire(`${prefix}${key}`, ttlSeconds)) === 1;
    },
  };
}
