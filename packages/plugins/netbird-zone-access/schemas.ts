import { envDefault } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const NetbirdZoneAccessConfigSchema = z
  .object({
    apiBaseUrl: z
      .string()
      .url()
      .default(envDefault('NETBIRD_API_URL', 'https://api.netbird.io'))
      .describe('Base URL of the NetBird management API.'),
    apiToken: z
      .string()
      .min(1, 'apiToken must be set — provide a NetBird personal access token')
      .default(envDefault('NETBIRD_API_TOKEN'))
      .describe('NetBird personal access token used to authenticate management API calls.'),
    sharedGroupBridges: z
      .string()
      .default(envDefault('NETBIRD_GROUP_BRIDGES', 'Brokkr Bridges'))
      .describe('Name of the shared NetBird group that all bridge peers belong to.'),
    sharedGroupSupport: z
      .string()
      .default(envDefault('NETBIRD_GROUP_SUPPORT', 'Support Agents,support'))
      .describe(
        'Comma-separated names of the shared NetBird groups whose peers reach every zone bridge and host and hold the route to every zone subnet.',
      ),
    sharedGroupHosts: z
      .string()
      .default(envDefault('NETBIRD_GROUP_HOSTS', 'Marketplace Hosts'))
      .describe('Name of the shared NetBird group for marketplace hosts.'),
    sharedGroupHydraAdmins: z
      .string()
      .default(envDefault('NETBIRD_GROUP_HYDRA_ADMINS', 'Hydra-Admins'))
      .describe('Name of the shared NetBird group for Hydra administrators.'),
  })
  .describe('netbird-zone-access plugin settings.');

export type NetbirdZoneAccessConfig = z.infer<typeof NetbirdZoneAccessConfigSchema>;

export const LedgerKindSchema = z
  .enum([
    'zoneGroup',
    'bridgeGroup',
    'hostsGroup',
    'network',
    'router',
    'policyBridgeHosts',
    'policySupport',
    'policyHydraAdmins',
    'bridgeSetupKey',
  ])
  .describe('Kind of NetBird object tracked in the reconciliation ledger.');

export type LedgerKind = z.infer<typeof LedgerKindSchema>;

export const NetworkResourceRowSchema = z
  .object({
    zoneId: z.string().uuid().describe('Zone this network resource belongs to.'),
    address: z.string().describe('CIDR or host address exposed by the resource.'),
    externalId: z.string().describe('Identifier of the network resource in NetBird.'),
  })
  .describe('One tracked NetBird network resource for a zone.');

export type NetworkResourceRow = z.infer<typeof NetworkResourceRowSchema>;

export const NetworkResourceListSchema = z
  .array(NetworkResourceRowSchema)
  .describe('All tracked NetBird network resources for a zone.');

export const LedgerRowSchema = z
  .object({
    id: z.string().uuid().describe('Ledger row UUID.'),
    zoneId: z.string().uuid().describe('Zone this ledger row belongs to.'),
    kind: LedgerKindSchema.describe('Which NetBird object this row tracks.'),
    externalId: z.string().describe('Identifier of the object in NetBird.'),
    createdAt: z.coerce.date().describe('Timestamp the ledger row was created.'),
    updatedAt: z.coerce.date().describe('Timestamp the ledger row was last updated.'),
  })
  .describe('One row from the plugin reconciliation ledger.');

export type LedgerRow = z.infer<typeof LedgerRowSchema>;

export const LedgerListResponseSchema = z.array(LedgerRowSchema).describe('All ledger rows for the requested zone.');

export const ReconcileKindSchema = z
  .enum([...LedgerKindSchema.options, 'networkResource'])
  .describe('Object kind touched during a reconcile pass.');

export type ReconcileKind = z.infer<typeof ReconcileKindSchema>;

export const ReconcileResultSchema = z
  .object({
    zoneId: z.string().uuid().describe('Zone that was reconciled.'),
    createdKinds: z.array(ReconcileKindSchema).describe('Object kinds created during this reconcile.'),
    updatedKinds: z.array(ReconcileKindSchema).describe('Object kinds updated during this reconcile.'),
    deletedKinds: z.array(ReconcileKindSchema).describe('Object kinds deleted during this reconcile.'),
    tornDown: z.boolean().describe('Whether the zone access was fully torn down.'),
  })
  .describe('Outcome of a single zone reconcile pass.');

export type ReconcileResult = z.infer<typeof ReconcileResultSchema>;

export const GrantRequestSchema = z
  .object({
    zoneId: z.string().uuid().describe('Zone to grant just-in-time access to.'),
    ttlHours: z
      .number()
      .int()
      .min(24, 'ttlHours must be at least 24 — NetBird setup keys require a minimum 24-hour expiration')
      .max(168)
      .describe(
        'Lifetime of the grant in hours, from 24 (NetBird setup keys reject a shorter expires_in) up to 168 (7 days).',
      ),
  })
  .describe('Request to mint a just-in-time zone-access grant.');

export type GrantRequest = z.infer<typeof GrantRequestSchema>;

export const GrantResponseSchema = z
  .object({
    id: z.string().uuid().describe('Grant UUID.'),
    zoneId: z.string().uuid().describe('Zone the grant applies to.'),
    setupKey: z.string().describe('NetBird setup key the requester enrolls their peer with.'),
    expiresAt: z.coerce.date().describe('Timestamp the grant expires and access is revoked.'),
  })
  .describe('Newly minted just-in-time zone-access grant.');

export type GrantResponse = z.infer<typeof GrantResponseSchema>;

export const GrantRowSchema = z
  .object({
    id: z.string().uuid().describe('Grant UUID.'),
    zoneId: z.string().uuid().describe('Zone the grant applies to.'),
    requestedBy: z.string().describe('User ID of the requester.'),
    requestedByEmail: z.string().nullable().describe('Email of the requester, or null if unavailable.'),
    groupId: z.string().describe('NetBird group ID created for this grant.'),
    policyId: z.string().describe('NetBird policy ID created for this grant.'),
    setupKeyId: z.string().describe('NetBird setup key ID minted for this grant.'),
    createdAt: z.coerce.date().describe('Timestamp the grant was created.'),
    expiresAt: z.coerce.date().describe('Timestamp the grant expires.'),
    revokedAt: z.coerce.date().nullable().describe('Timestamp the grant was revoked, or null if still active.'),
  })
  .describe('One row from the plugin grant ledger.');

export type GrantRow = z.infer<typeof GrantRowSchema>;

export const GrantListResponseSchema = z.array(GrantRowSchema).describe('All grant rows for the requested zone.');

export const BridgeSetupKeyRequestSchema = z
  .object({
    bridgeName: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe('Optional bridge identifier appended to the setup key name for auditing.'),
  })
  .describe('Request to mint a persistent bridge enrollment setup key for a zone.');

export type BridgeSetupKeyRequest = z.infer<typeof BridgeSetupKeyRequestSchema>;

export const BridgeSetupKeyResponseSchema = z
  .object({
    zoneId: z.string().uuid().describe('Zone the setup key enrolls a bridge into.'),
    setupKey: z.string().describe('Plaintext single-use NetBird setup key, returned exactly once and never persisted.'),
    managementUrl: z.string().url().describe('NetBird management URL the bridge enrolls against.'),
    expiresAt: z.coerce.date().describe('Timestamp after which the unused setup key can no longer enroll a peer.'),
  })
  .describe('Newly minted persistent bridge enrollment setup key.');

export type BridgeSetupKeyResponse = z.infer<typeof BridgeSetupKeyResponseSchema>;

const NetbirdObjectRefSchema = z
  .union([z.string(), z.object({ id: z.string() })])
  .describe('Reference to a NetBird object, returned either as a bare ID or as an object carrying its ID.');

export const NetbirdAccountSchema = z
  .object({
    id: z.string().describe('NetBird account ID.'),
    settings: z
      .object({
        network_range: z.string().nullish().describe('CIDR the account allocates peer overlay addresses from.'),
      })
      .describe('Account settings.'),
  })
  .describe('NetBird account as returned by the management API.');

export type NetbirdAccount = z.infer<typeof NetbirdAccountSchema>;

export const NetbirdAccountListSchema = z.array(NetbirdAccountSchema).describe('List of NetBird accounts.');

export const NetbirdGroupSchema = z
  .object({
    id: z.string().describe('NetBird group ID.'),
    name: z.string().describe('NetBird group name.'),
    peers: z
      .array(NetbirdObjectRefSchema)
      .nullish()
      .describe('Peers in the group. Self-hosted NetBird (combined server) returns null for empty groups.'),
    resources: z
      .array(z.object({ id: z.string(), type: z.string() }))
      .nullish()
      .describe('Network resources assigned to the group.'),
  })
  .describe('NetBird group as returned by the management API.');

export type NetbirdGroup = z.infer<typeof NetbirdGroupSchema>;

export const NetbirdGroupListSchema = z.array(NetbirdGroupSchema).describe('List of NetBird groups.');

export const NetbirdNetworkSchema = z
  .object({
    id: z.string().describe('NetBird network ID.'),
    name: z.string().describe('NetBird network name.'),
  })
  .describe('NetBird network as returned by the management API.');

export type NetbirdNetwork = z.infer<typeof NetbirdNetworkSchema>;

export const NetbirdNetworkListSchema = z.array(NetbirdNetworkSchema).describe('List of NetBird networks.');

export const NetbirdRouterSchema = z
  .object({
    id: z.string().describe('NetBird network router ID.'),
    network_id: z.string().optional().describe('ID of the network this router belongs to.'),
    peer_groups: z
      .array(z.string())
      .nullish()
      .describe('Group IDs whose peers act as routers. Self-hosted NetBird returns null when empty.'),
  })
  .describe('NetBird network router as returned by the management API.');

export type NetbirdRouter = z.infer<typeof NetbirdRouterSchema>;

export const NetbirdNetworkResourceSchema = z
  .object({
    id: z.string().describe('NetBird network resource ID.'),
    name: z.string().optional().describe('NetBird network resource name.'),
    address: z.string().describe('CIDR or host address exposed by this resource.'),
    groups: z
      .array(z.object({ id: z.string().describe('NetBird group ID.') }))
      .nullish()
      .describe('Access groups whose peers reach this resource. Self-hosted NetBird returns null when empty.'),
  })
  .describe('NetBird network resource as returned by the management API.');

export type NetbirdNetworkResource = z.infer<typeof NetbirdNetworkResourceSchema>;

export const NetbirdPolicySchema = z
  .object({
    id: z.string().describe('NetBird policy ID.'),
    name: z.string().describe('NetBird policy name.'),
    enabled: z.boolean().describe('Whether the policy is currently enabled.'),
  })
  .describe('NetBird access policy as returned by the management API.');

export type NetbirdPolicy = z.infer<typeof NetbirdPolicySchema>;

export const NetbirdPolicyRuleSchema = z
  .object({
    name: z.string().optional().describe('Rule name.'),
    enabled: z.boolean().optional().describe('Whether the rule is enabled.'),
    action: z.string().optional().describe('Rule action, accept or drop.'),
    bidirectional: z.boolean().optional().describe('Whether traffic is allowed in both directions.'),
    protocol: z.string().optional().describe('Protocol the rule applies to.'),
    sources: z.array(NetbirdObjectRefSchema).nullish().describe('Source groups of the rule.'),
    destinations: z.array(NetbirdObjectRefSchema).nullish().describe('Destination groups of the rule.'),
  })
  .describe('One rule of a NetBird access policy.');

export const NetbirdPolicyDetailSchema = NetbirdPolicySchema.extend({
  rules: z.array(NetbirdPolicyRuleSchema).nullish().describe('Rules of the policy.'),
}).describe('NetBird access policy including its rules.');

export type NetbirdPolicyDetail = z.infer<typeof NetbirdPolicyDetailSchema>;

export const NetbirdPolicyListSchema = z.array(NetbirdPolicyDetailSchema).describe('List of NetBird access policies.');

export const NetbirdSetupKeySchema = z
  .object({
    id: z.string().describe('NetBird setup key ID.'),
    key: z.string().describe('Plaintext setup key value used to enroll a peer.'),
    expires: z.string().optional().describe('RFC 3339 timestamp the setup key expires, if set.'),
  })
  .describe('NetBird setup key as returned by the management API.');

export type NetbirdSetupKey = z.infer<typeof NetbirdSetupKeySchema>;
