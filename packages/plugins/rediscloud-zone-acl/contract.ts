import { API_PREFIX } from '@hydrahost/plugin-sdk';
import { initContract } from '@ts-rest/core';
import { z } from 'zod';

import {
  MessageSchema,
  ReconcileResultSchema,
  RunStartedSchema,
  StatusSchema,
  ZoneAclCredentialSchema,
  ZoneListSchema,
} from './schemas';

const c = initContract();

// Only routes with a registered @TsRestHandler belong here (plugin.ts publishes this into the
// merged API/OpenAPI doc) — an unhandled route here 404s at runtime despite being advertised.
export const contractFragment = c.router(
  {
    rediscloudZoneAclReconcile: {
      method: 'POST',
      path: '/plugins/rediscloud-zone-acl/reconcile',
      body: z.object({}).optional(),
      responses: { 200: ReconcileResultSchema },
      summary: 'Reconcile RedisCloud zone ACLs',
      description:
        'Triggers an immediate reconcile of RedisCloud ACL users/roles/rules against active Hydra OS zones; creates missing and deactivates orphaned entries. Idempotent.',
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
    rediscloudZoneAclStatus: {
      method: 'GET',
      path: '/plugins/rediscloud-zone-acl/status',
      responses: { 200: StatusSchema },
      summary: 'Get RedisCloud zone-ACL status',
      description:
        'Returns whether the subsystem is configured, the current RedisCloud database status, the run in progress with its progress, and the last finished run with its per-zone results. Operator-only.',
      metadata: { visibility: 'internal' as const },
    },
    rediscloudZoneAclZones: {
      method: 'GET',
      path: '/plugins/rediscloud-zone-acl/zones',
      responses: { 200: ZoneListSchema },
      summary: 'List zone ACL ledger state',
      description:
        'Lists every live zone with its RedisCloud ACL ledger row, whether a credential is stored, and the error the last run recorded for it. Operator-only.',
      metadata: { visibility: 'internal' as const },
    },
    rediscloudZoneAclProvision: {
      method: 'POST',
      path: '/plugins/rediscloud-zone-acl/zones/:zoneId/provision',
      pathParams: z.object({ zoneId: z.string().uuid().describe('Zone UUID to provision.') }),
      body: z.object({}).optional(),
      responses: {
        202: RunStartedSchema,
        404: MessageSchema,
        409: MessageSchema,
      },
      summary: 'Provision one zone ACL',
      description:
        'Starts a background run limited to one zone: adopts or creates its ACL user, role, and rule. 404 for an unknown or deleted zone, 409 while another run is in progress.',
      metadata: { visibility: 'internal' as const },
    },
    rediscloudZoneAclCancel: {
      method: 'POST',
      path: '/plugins/rediscloud-zone-acl/cancel',
      body: z.object({}).optional(),
      responses: { 202: MessageSchema, 404: MessageSchema },
      summary: 'Cancel the RedisCloud zone-ACL run',
      description:
        'Asks the run in progress to stop. It stops at the next zone boundary, or sooner if that zone is waiting for the database to go active; it never aborts an individual RedisCloud request mid-flight. Records what it finished. 404 when no run is in progress.',
      metadata: { visibility: 'internal' as const },
    },
  },
  { pathPrefix: API_PREFIX },
);
