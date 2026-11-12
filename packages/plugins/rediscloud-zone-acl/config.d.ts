import type { z } from 'zod';

import type { RedisCloudZoneAclConfigSchema } from './schemas';

declare module '@hydrahost/plugin-sdk' {
  interface PluginSettings {
    '@hydrahost/plugin-rediscloud-zone-acl': z.input<typeof RedisCloudZoneAclConfigSchema>;
  }
}
