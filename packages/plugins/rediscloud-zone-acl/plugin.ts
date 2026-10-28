import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { RedisCloudZoneAclConfigSchema } from './schemas';

export const rediscloudZoneAclManifest = definePlugin({
  id: 'rediscloud-zone-acl',
  version: '0.1.0',
  schemaName: 'plugin_rediscloud_zone_acl',
  migrationsDir: join(__dirname, '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: RedisCloudZoneAclConfigSchema,
});

export default rediscloudZoneAclManifest;
