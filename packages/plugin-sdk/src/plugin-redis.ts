export const PLUGIN_REDIS_CLIENT = Symbol.for('@hydrahost/plugin-sdk/REDIS_CLIENT');

export interface PluginRedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Writes the key only when it is absent; resolves `true` when this call wrote it. */
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Extends the key's ttl only while it still holds `value`. @experimental */
  extendIfValue(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  /** Deletes the key only while it still holds `value`; resolves `true` when this call deleted it. @experimental */
  deleteIfValue(key: string, value: string): Promise<boolean>;
  /** Sets a ttl on the key; resolves `true` when the key existed. @experimental */
  expire(key: string, ttlSeconds: number): Promise<boolean>;
}
