import { describe, expect, it } from 'vitest';

import { loadRedisConfig } from '../redis.config';

describe('loadRedisConfig — REDIS_SCAN_COUNT', () => {
  it('defaults to 1000 so a full-keyspace SCAN on a high-latency Redis stays within the hub job wait', () => {
    expect(loadRedisConfig({}).scanCount).toBe(1000);
  });

  it('reads REDIS_SCAN_COUNT so operators can raise the page size without a rebuild', () => {
    expect(loadRedisConfig({ REDIS_SCAN_COUNT: '10000' }).scanCount).toBe(10_000);
  });

  it('rejects a non-integer REDIS_SCAN_COUNT instead of silently scanning with a bad page size', () => {
    expect(() => loadRedisConfig({ REDIS_SCAN_COUNT: 'lots' })).toThrow('REDIS_SCAN_COUNT must be an integer');
  });
});
