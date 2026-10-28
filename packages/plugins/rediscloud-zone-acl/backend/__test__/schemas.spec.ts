import { describe, expect, it } from 'vitest';

import { RedisCloudZoneAclConfigSchema } from '../../schemas';

const base = {
  apiKey: 'key',
  apiSecret: 'secret',
  subscriptionName: 'sub',
  databaseName: 'db',
  kek: 'a'.repeat(64),
};

describe('RedisCloudZoneAclConfigSchema.apiBaseUrl', () => {
  it('defaults to the RedisCloud https endpoint', () => {
    expect(RedisCloudZoneAclConfigSchema.parse(base).apiBaseUrl).toBe('https://api.redislabs.com/v1');
  });

  it('accepts an https override', () => {
    expect(
      RedisCloudZoneAclConfigSchema.parse({ ...base, apiBaseUrl: 'https://api.example.test/v1' }).apiBaseUrl,
    ).toBe('https://api.example.test/v1');
  });

  it.each(['http://api.redislabs.com/v1', 'http://169.254.169.254', 'ftp://api.redislabs.com', 'not a url'])(
    'rejects %s',
    (apiBaseUrl) => {
      expect(RedisCloudZoneAclConfigSchema.safeParse({ ...base, apiBaseUrl }).success).toBe(false);
    },
  );
});
