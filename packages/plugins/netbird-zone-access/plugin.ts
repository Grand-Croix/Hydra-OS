import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { NetbirdZoneAccessConfigSchema } from './schemas';

export const netbirdZoneAccessManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_netbird_zone_access',
  dataAccess: 'full',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: NetbirdZoneAccessConfigSchema,
  routePolicy: { default: 'tenant' },
  permissions: [
    {
      resource: 'netbird',
      action: 'read',
      description: 'View NetBird zone access ledgers and grants',
      audit: 'read-only',
    },
    {
      resource: 'netbird',
      action: 'reconcile',
      description: 'Reconcile NetBird access for a zone',
      audit: 'mutating',
    },
    {
      resource: 'netbird',
      action: 'mint-setup-key',
      description: 'Mint a persistent zone controller enrollment setup key',
      audit: 'mutating',
    },
    {
      resource: 'netbird',
      action: 'request-grant',
      description: 'Request a time-limited NetBird access grant for a zone',
      audit: 'mutating',
    },
  ],
  roleGrants: {
    operator: ['netbird:reconcile', 'netbird:mint-setup-key', 'netbird:request-grant'],
  },
});

export default netbirdZoneAccessManifest;
