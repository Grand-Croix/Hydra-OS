import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { NetbirdZoneAccessConfigSchema } from './schemas';

export const netbirdZoneAccessManifest = definePlugin({
  id: 'netbird-zone-access',
  version: '0.1.0',
  schemaName: 'plugin_netbird_zone_access',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: NetbirdZoneAccessConfigSchema,
});

export default netbirdZoneAccessManifest;
