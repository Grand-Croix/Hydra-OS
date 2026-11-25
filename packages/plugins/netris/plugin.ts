import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { pluginManifest } from './manifest';
import { NetrisConfigSchema } from './schemas';

// Deliberately no `allowedGates`: provisioning hooks via the hydraos/sdn-provider/v1 contract, not a lifecycle gate.
export const netrisManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_netris',
  dataAccess: 'full',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  configSchema: NetrisConfigSchema,
});

export default netrisManifest;
