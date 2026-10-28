import { API_PREFIX } from '@hydrahost/plugin-sdk';
import { initContract } from '@ts-rest/core';
import { z } from 'zod';

import {
  BridgeSetupKeyRequestSchema,
  BridgeSetupKeyResponseSchema,
  GrantListResponseSchema,
  GrantRequestSchema,
  GrantResponseSchema,
  LedgerListResponseSchema,
  ReconcileResultSchema,
} from './schemas';

const c = initContract();

export const contractFragment = c.router(
  {
    netbirdReconcileZone: {
      method: 'POST',
      path: '/plugins/netbird-zone-access/zones/:zoneId/reconcile',
      body: z.object({}),
      responses: { 200: ReconcileResultSchema },
      summary: 'Reconcile NetBird access for a zone',
      description:
        'Recomputes and applies the NetBird network, groups, and setup keys that back a zone, converging the provider to match the desired state and returning the resulting reconciliation summary.',
    },
    netbirdListLedger: {
      method: 'GET',
      path: '/plugins/netbird-zone-access/zones/:zoneId/ledger',
      responses: { 200: LedgerListResponseSchema },
      summary: 'List NetBird reconciliation ledger for a zone',
      description:
        'Returns the audit ledger of NetBird reconciliation actions taken for the zone, newest first, so operators can trace what was created, updated, or removed on the provider.',
    },
    netbirdMintBridgeSetupKey: {
      method: 'POST',
      path: '/plugins/netbird-zone-access/zones/:zoneId/bridge-setup-key',
      body: BridgeSetupKeyRequestSchema,
      responses: { 200: BridgeSetupKeyResponseSchema },
      summary: 'Mint a persistent bridge enrollment setup key',
      description:
        'Issues a non-ephemeral single-use NetBird setup key that enrolls a bridge as a permanent peer in the zone, bridge, and shared bridges groups. The plaintext key is returned exactly once and only its NetBird ID is retained for later revocation.',
    },
    netbirdRequestGrant: {
      method: 'POST',
      path: '/plugins/netbird-zone-access/grants',
      body: GrantRequestSchema,
      responses: { 200: GrantResponseSchema },
      summary: 'Request a NetBird access grant',
      description:
        'Issues a NetBird access grant for the requested zone, returning the created grant together with the setup key material the caller needs to join the network.',
    },
    netbirdListGrants: {
      method: 'GET',
      path: '/plugins/netbird-zone-access/grants',
      query: z.object({
        zoneId: z.string().uuid().optional().describe('Restrict the results to grants issued for this zone.'),
      }),
      responses: { 200: GrantListResponseSchema },
      summary: 'List NetBird access grants',
      description:
        'Returns the NetBird access grants visible to the caller, optionally filtered to a single zone via the zoneId query parameter.',
    },
  },
  { pathPrefix: API_PREFIX },
);
