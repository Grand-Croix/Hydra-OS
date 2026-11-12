import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RedisCloudZoneAclConfigSchema } from '../../schemas';

const ENV_NAMES = [
  'REDISCLOUD_API_KEY',
  'REDISCLOUD_API_SECRET',
  'REDISCLOUD_SUBSCRIPTION_NAME',
  'REDISCLOUD_DATABASE_NAME',
  'REDISCLOUD_ZONE_ACL_KEK',
  'REDISCLOUD_API_BASE_URL',
];

const KEK = 'a'.repeat(64);

const REQUIRED = {
  apiKey: 'api-key',
  apiSecret: 'api-secret',
  subscriptionName: 'brokkr-subscription',
  databaseName: 'brokkr-database',
  kek: KEK,
};

const failingPaths = (settings: Record<string, unknown>): string[] =>
  RedisCloudZoneAclConfigSchema.safeParse(settings).error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('RedisCloudZoneAclConfigSchema environment defaults', () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) vi.stubEnv(name, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads its settings from the environment when the file gives none', () => {
    vi.stubEnv('REDISCLOUD_API_KEY', 'api-key');
    vi.stubEnv('REDISCLOUD_API_SECRET', 'api-secret');
    vi.stubEnv('REDISCLOUD_SUBSCRIPTION_NAME', 'brokkr-subscription');
    vi.stubEnv('REDISCLOUD_DATABASE_NAME', 'brokkr-database');
    vi.stubEnv('REDISCLOUD_ZONE_ACL_KEK', KEK);
    vi.stubEnv('REDISCLOUD_API_BASE_URL', 'https://redis.example.com/v1');

    expect(RedisCloudZoneAclConfigSchema.parse({})).toEqual({
      ...REQUIRED,
      apiBaseUrl: 'https://redis.example.com/v1',
    });
  });

  it("applies today's fallbacks when no variable is set", () => {
    expect(failingPaths({})).toEqual(['apiKey', 'apiSecret', 'subscriptionName', 'databaseName', 'kek']);
    expect(RedisCloudZoneAclConfigSchema.parse(REQUIRED)).toEqual({
      ...REQUIRED,
      apiBaseUrl: 'https://api.redislabs.com/v1',
    });
  });

  it('rejects an empty apiKey', () => {
    expect(failingPaths({ ...REQUIRED, apiKey: '' })).toEqual(['apiKey']);
  });

  it('rejects an empty apiSecret', () => {
    expect(failingPaths({ ...REQUIRED, apiSecret: '' })).toEqual(['apiSecret']);
  });

  it('rejects an empty subscriptionName', () => {
    expect(failingPaths({ ...REQUIRED, subscriptionName: '' })).toEqual(['subscriptionName']);
  });

  it('rejects an empty databaseName', () => {
    expect(failingPaths({ ...REQUIRED, databaseName: '' })).toEqual(['databaseName']);
  });
});
