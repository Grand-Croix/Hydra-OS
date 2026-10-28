import { API_PREFIX } from '@hydrahost/plugin-sdk';
import { initContract } from '@ts-rest/core';
import { z } from 'zod';

import { ReconcileResultSchema, ZoneAclCredentialSchema } from './schemas';

const c = initContract();

export const contractFragment = c.router(
  {
    rediscloudZoneAclReconcile: {
      method: 'POST',
      path: '/plugins/rediscloud-zone-acl/reconcile',
      body: z.object({}).optional(),
      responses: { 200: ReconcileResultSchema },
      summary: 'Reconcile RedisCloud zone ACLs',
      description:
        'Triggers an immediate reconcile of RedisCloud ACL users/roles/rules against active brokkr zones; creates missing and deactivates orphaned entries. Idempotent.',
      metadata: { visibility: 'internal' as const },
    },
    rediscloudZoneAclCredential: {
      method: 'GET',
      path: '/plugins/rediscloud-zone-acl/zones/:zoneId/credential',
      pathParams: z.object({ zoneId: z.string().describe('Zone UUID whose spoke ACL credential to fetch.') }),
      responses: { 200: ZoneAclCredentialSchema, 404: z.object({ message: z.string() }) },
      summary: 'Fetch a spoke ACL credential',
      description:
        'Returns the plaintext spoke ACL password and per-zone encryption key for an active zone, unwrapped from the ledger with the plugin KEK, for delivery to the spoke. Operator-only.',
      metadata: { visibility: 'internal' as const },
    },
  },
  { pathPrefix: API_PREFIX },
);
