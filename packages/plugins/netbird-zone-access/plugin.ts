import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { NetbirdZoneAccessConfigSchema } from './schemas';

export const netbirdZoneAccessManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_netbird_zone_access',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: NetbirdZoneAccessConfigSchema,
});

export default netbirdZoneAccessManifest;
