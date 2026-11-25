import { join } from 'path';

import { definePlugin } from '@hydrahost/plugin-sdk';

import { contractFragment } from './contract';
import { pluginManifest } from './manifest';
import { REDISCLOUD_ACTIONS, REDISCLOUD_RESOURCE } from './permissions';
import { RedisCloudZoneAclConfigSchema } from './schemas';

export const rediscloudZoneAclManifest = definePlugin({
  ...pluginManifest,
  schemaName: 'plugin_rediscloud_zone_acl',
  dataAccess: 'full',
  migrationsDir: join(__dirname, '..', '..', 'database', 'migrations'),
  backendModule: () => import('./backend'),
  contract: contractFragment,
  configSchema: RedisCloudZoneAclConfigSchema,
  routePolicy: { default: 'tenant' },
  permissions: [
    {
      resource: REDISCLOUD_RESOURCE,
      action: REDISCLOUD_ACTIONS.reconcile,
      description: 'Reconcile Redis Cloud zone ACLs',
      audit: 'mutating',
    },
    {
      resource: REDISCLOUD_RESOURCE,
      action: REDISCLOUD_ACTIONS.revealCredential,
      description: 'Reveal a zone spoke Redis ACL credential and its at-rest encryption key',
      audit: 'mutating',
    },
    {
      resource: REDISCLOUD_RESOURCE,
      action: REDISCLOUD_ACTIONS.status,
      description: 'View Redis Cloud zone-ACL subsystem status',
      audit: 'read-only',
    },
    {
      resource: REDISCLOUD_RESOURCE,
      action: REDISCLOUD_ACTIONS.listZones,
      description: 'List every zone and its Redis Cloud ACL ledger state',
      audit: 'read-only',
    },
    {
      resource: REDISCLOUD_RESOURCE,
      action: REDISCLOUD_ACTIONS.provision,
      description: 'Start a background Redis Cloud ACL provisioning run for one zone',
      audit: 'mutating',
    },
    {
      resource: REDISCLOUD_RESOURCE,
      action: REDISCLOUD_ACTIONS.cancel,
      description: 'Cancel the Redis Cloud zone-ACL run in progress',
      audit: 'mutating',
    },
  ],
  roleGrants: {
    operator: [
      `${REDISCLOUD_RESOURCE}:${REDISCLOUD_ACTIONS.reconcile}`,
      `${REDISCLOUD_RESOURCE}:${REDISCLOUD_ACTIONS.revealCredential}`,
      `${REDISCLOUD_RESOURCE}:${REDISCLOUD_ACTIONS.status}`,
      `${REDISCLOUD_RESOURCE}:${REDISCLOUD_ACTIONS.listZones}`,
      `${REDISCLOUD_RESOURCE}:${REDISCLOUD_ACTIONS.provision}`,
      `${REDISCLOUD_RESOURCE}:${REDISCLOUD_ACTIONS.cancel}`,
    ],
  },
});

export default rediscloudZoneAclManifest;
