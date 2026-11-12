import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { RedisCloudZoneAclConfigSchema } from './schemas';

export const rediscloudZoneAclManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_rediscloud_zone_acl',
  migrationsDir: join(__dirname, '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: RedisCloudZoneAclConfigSchema,
});

export default rediscloudZoneAclManifest;
