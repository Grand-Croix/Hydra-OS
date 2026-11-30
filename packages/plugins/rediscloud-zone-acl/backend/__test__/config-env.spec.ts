import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RedisCloudZoneAclConfigSchema } from '../../schemas';

const ENV_NAMES = [
  'REDISCLOUD_API_KEY',
  'REDISCLOUD_API_SECRET',
  'REDISCLOUD_SUBSCRIPTION_NAME',
  'REDISCLOUD_DATABASE_NAME',
  'REDISCLOUD_ZONE_ACL_KEK',
  'REDISCLOUD_API_BASE_URL',
  'REDISCLOUD_MODE',
  'HYDRAOS_OPERATOR_ORG_ID',
];

const KEK = 'a'.repeat(64);

const REQUIRED = {
  apiKey: 'api-key',
  apiSecret: 'api-secret',
  subscriptionName: 'hydraos-subscription',
  databaseName: 'hydraos-database',
  kek: KEK,
};

const ADMIN_ORG = '77777777-7777-4777-8777-777777777777';

const DEFAULTED = { ...REQUIRED, mode: 'apply', adminOrganizationId: '' };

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
    vi.stubEnv('REDISCLOUD_SUBSCRIPTION_NAME', 'hydraos-subscription');
    vi.stubEnv('REDISCLOUD_DATABASE_NAME', 'hydraos-database');
    vi.stubEnv('REDISCLOUD_ZONE_ACL_KEK', KEK);
    vi.stubEnv('REDISCLOUD_API_BASE_URL', 'https://redis.example.com/v1');

    vi.stubEnv('REDISCLOUD_MODE', 'plan');
    vi.stubEnv('HYDRAOS_OPERATOR_ORG_ID', ADMIN_ORG);

    expect(RedisCloudZoneAclConfigSchema.parse({})).toEqual({
      ...REQUIRED,
      apiBaseUrl: 'https://redis.example.com/v1',
      mode: 'plan',
      adminOrganizationId: ADMIN_ORG,
    });
  });

  it("applies today's fallbacks when no variable is set", () => {
    expect(failingPaths({})).toEqual(['apiKey', 'apiSecret', 'subscriptionName', 'databaseName', 'kek']);
    expect(RedisCloudZoneAclConfigSchema.parse(REQUIRED)).toEqual({
      ...DEFAULTED,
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

  it('treats an empty REDISCLOUD_MODE as unset and defaults to apply', () => {
    vi.stubEnv('REDISCLOUD_MODE', '');

    expect(RedisCloudZoneAclConfigSchema.parse(REQUIRED).mode).toBe('apply');
  });

  it.each(['Plan', 'dry-run', 'plan '])('refuses the mode %j instead of falling back to apply', (mode) => {
    vi.stubEnv('REDISCLOUD_MODE', mode);

    expect(failingPaths(REQUIRED)).toEqual(['mode']);
  });
});
