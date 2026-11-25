import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { HydraConnectConfigSchema } from './schemas';

export const hydraConnectManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_hydra_connect',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  routePolicy: { default: 'tenant' },
  configSchema: HydraConnectConfigSchema,
  permissions: [
    {
      resource: 'hydra-connect',
      action: 'read',
      description: 'View whether this hub reports anonymous usage events to Hydra Connect',
      audit: 'read-only',
    },
  ],
});

export default hydraConnectManifest;
