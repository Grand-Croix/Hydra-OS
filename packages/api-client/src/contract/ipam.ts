import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { DeleteImpactSchema, ForceDeleteQuerySchema } from '../schemas/delete-impact';
import {
  AllocateNextPrefixRequestSchema,
  CreateIpAddressRequestSchema,
  CreateIpRangeRequestSchema,
  CreatePrefixRequestSchema,
  CreateVlanRequestSchema,
  CreateVrfRequestSchema,
  DetectIpRangeOverlapRequestSchema,
  DetectPrefixOverlapRequestSchema,
  DhcpLeaseSchema,
  DhcpReservationSchema,
  IpAddressDetailSchema,
  IpAddressListQuerySchema,
  IpAddressListResponseSchema,
  IpAddressReadSchema,
  IpAddressSchema,
  IpamChangelogListResponseSchema,
  IpamChangelogQuerySchema,
  IpRangeListQuerySchema,
  IpRangeListResponseSchema,
  IpRangeOverlapResultSchema,
  IpRangeSchema,
  Ipv4Schema,
  PrefixBootReadinessQuerySchema,
  PrefixBootReadinessSchema,
  PrefixDetailSchema,
  PrefixDhcpConfigSchema,
  PrefixDhcpServingSchema,
  PrefixListQuerySchema,
  PrefixListResponseSchema,
  PrefixOverlapResultSchema,
  PrefixSchema,
  PrefixTreeQuerySchema,
  PrefixTreeResponseSchema,
  PrefixUtilizationSchema,
  PrefixVrrpBindingSchema,
  UpdateIpAddressRequestSchema,
  UpdateIpRangeRequestSchema,
  UpdatePrefixDhcpConfigSchema,
  UpdatePrefixRequestSchema,
  UpdateVlanRequestSchema,
  UpdateVrfRequestSchema,
  ValidatePrefixGatewayRequestSchema,
  ValidatePrefixGatewayResultSchema,
  VlanListQuerySchema,
  VlanListResponseSchema,
  VlanSchema,
  VrfListQuerySchema,
  VrfListResponseSchema,
  VrfSchema,
  VrrpBindingsSchema,
} from '../schemas/ipam';
import { ErrorResponseSchema } from '../schemas/responses';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses, authedRoleGatedErrorResponses, forceDeleteErrorResponses } from './responses';

const c = initContract();

const IdParamSchema = z.object({
  id: z.string().uuid(),
});

export const ipamRoutes = c.router({
  getVrf: {
    method: 'GET',
    path: '/ipam/vrfs/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: VrfSchema, 404: ErrorResponseSchema },
    summary: 'Get VRF by ID',
    description: 'Returns a single VRF by its UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  listVrfs: {
    method: 'GET',
    path: '/ipam/vrfs',
    query: VrfListQuerySchema,
    responses: { ...authedErrorResponses, 200: VrfListResponseSchema },
    summary: 'List VRFs',
    description:
      "Returns a paginated list of the organization's VRFs (virtual routing & forwarding instances), optionally filtered by search.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  createVrf: {
    method: 'POST',
    path: '/ipam/vrfs',
    body: CreateVrfRequestSchema,
    responses: { ...authedErrorResponses, 201: VrfSchema, 400: ErrorResponseSchema, 409: ErrorResponseSchema },
    summary: 'Create VRF',
    description: 'Creates a new VRF (virtual routing & forwarding instance) for routing-table isolation.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  updateVrf: {
    method: 'PATCH',
    path: '/ipam/vrfs/:id',
    pathParams: IdParamSchema,
    body: UpdateVrfRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: VrfSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update VRF',
    description: "Updates an existing VRF's name, route distinguisher, or description.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  archiveVrf: {
    method: 'DELETE',
    path: '/ipam/vrfs/:id',
    pathParams: IdParamSchema,
    query: ForceDeleteQuerySchema,
    responses: { ...forceDeleteErrorResponses, 200: VrfSchema },
    summary: 'Archive VRF',
    description:
      'Soft-deletes (archives) a VRF by its UUID. Returns 409 while the VRF still holds active prefixes, VLANs, ' +
      'IP addresses or IP ranges, unless `force` is set, which also archives them and deletes the gateways on them.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getVrfDeleteImpact: {
    method: 'GET',
    path: '/ipam/vrfs/:id/delete-impact',
    pathParams: IdParamSchema,
    responses: { ...authedRoleGatedErrorResponses, 200: DeleteImpactSchema, 404: ErrorResponseSchema },
    summary: 'Preview a forced VRF delete',
    description:
      'Counts the prefixes, VLANs, IP addresses, IP ranges and gateways a forced delete of the VRF would also remove, ' +
      'and the permission each removal needs.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefix: {
    method: 'GET',
    path: '/ipam/prefixes/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixDetailSchema, 404: ErrorResponseSchema },
    summary: 'Get prefix by ID',
    description: 'Returns a single prefix by its UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  listPrefixes: {
    method: 'GET',
    path: '/ipam/prefixes',
    query: PrefixListQuerySchema,
    responses: { ...authedErrorResponses, 200: PrefixListResponseSchema },
    summary: 'List prefixes',
    description:
      "Returns a paginated list of the organization's prefixes (CIDR network blocks), optionally filtered by zone, VRF, status, parent, or VLAN.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  createPrefix: {
    method: 'POST',
    path: '/ipam/prefixes',
    body: CreatePrefixRequestSchema,
    responses: {
      ...authedErrorResponses,
      201: PrefixSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Create prefix',
    description:
      'Creates a new prefix (CIDR network block), optionally nested under a parent prefix or assigned to a VRF.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  updatePrefix: {
    method: 'PATCH',
    path: '/ipam/prefixes/:id',
    pathParams: IdParamSchema,
    body: UpdatePrefixRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: PrefixSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update prefix',
    description: "Updates a prefix's status, pool flag, VRF, parent, VLAN, or gateway IP assignment.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  archivePrefix: {
    method: 'DELETE',
    path: '/ipam/prefixes/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixSchema, 404: ErrorResponseSchema },
    summary: 'Archive prefix',
    description: 'Soft-deletes (archives) a prefix by its UUID.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  setPrefixGateway: {
    method: 'POST',
    path: '/ipam/prefixes/:id/gateway',
    pathParams: IdParamSchema,
    body: z.object({ gatewayIpId: z.string().uuid() }),
    responses: {
      ...authedErrorResponses,
      200: PrefixSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Set gateway IP for prefix',
    description:
      'Assigns an existing IP address as the default gateway for the prefix. Returns 409 if the change conflicts with another gateway or prefix; retrying after a re-read resolves a lost race.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  clearPrefixGateway: {
    method: 'DELETE',
    path: '/ipam/prefixes/:id/gateway',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixSchema, 404: ErrorResponseSchema },
    summary: 'Clear gateway IP for prefix',
    description: 'Removes the gateway IP assignment from the prefix.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  setPrefixVrrpVip: {
    method: 'POST',
    path: '/ipam/prefixes/:id/vrrp-vip',
    pathParams: IdParamSchema,
    body: z.object({
      vrrpVipId: z
        .string()
        .uuid()
        .describe('Identifier of an existing IP address (within this prefix) to advertise as the VRRP floating IP.'),
      bindings: VrrpBindingsSchema.describe(
        'Per-bridge NIC bindings: each zone bridge that should hold the VIP, with its own NIC name (each bridge ' +
          'at most once). Bridges in the zone that are omitted will not bind the VIP. Replaces any existing ' +
          'bindings for this prefix.',
      ),
    }),
    responses: {
      ...authedErrorResponses,
      200: PrefixSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Set VRRP virtual IP for prefix',
    description:
      "Assigns an existing IP address as the prefix's VRRP floating IP and publishes it, per bridge, to the zone's " +
      'bridges (each on its own NIC). The prefix must be assigned to a zone and have role PRIMARY (the bridge/spoke ' +
      'data-plane subnet); assigning a VIP to any other role returns 400.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixVrrpBindings: {
    method: 'GET',
    path: '/ipam/prefixes/:id/vrrp-bindings',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: z.array(PrefixVrrpBindingSchema), 404: ErrorResponseSchema },
    summary: 'List per-bridge VRRP bindings for a prefix',
    description:
      "Returns the prefix's current per-bridge VIP NIC bindings (bridge id and name + iface), ordered by bridge name.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  clearPrefixVrrpVip: {
    method: 'DELETE',
    path: '/ipam/prefixes/:id/vrrp-vip',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixSchema, 404: ErrorResponseSchema },
    summary: 'Clear VRRP virtual IP for prefix',
    description: "Removes the prefix's VRRP floating IP assignment and withdraws it from the zone's bridges.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  validatePrefixGateway: {
    method: 'POST',
    path: '/ipam/prefixes/validate-gateway',
    body: ValidatePrefixGatewayRequestSchema,
    responses: { ...authedErrorResponses, 200: ValidatePrefixGatewayResultSchema, 404: ErrorResponseSchema },
    summary: 'Validate whether gateway IP can be applied to a prefix',
    description:
      "Checks whether the given IP address is eligible to serve as the prefix's gateway, without applying it.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  listChildPrefixes: {
    method: 'GET',
    path: '/ipam/prefixes/:id/children',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: z.array(PrefixSchema), 404: ErrorResponseSchema },
    summary: 'List child prefixes for a prefix',
    description: 'Returns the immediate child prefixes nested under the given parent prefix.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  listIpsInPrefix: {
    method: 'GET',
    path: '/ipam/prefixes/:id/ip-addresses',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: z.array(IpAddressSchema), 404: ErrorResponseSchema },
    summary: 'List IP addresses within a prefix',
    description: "Returns the IP addresses that fall within the given prefix's CIDR range.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixUtilization: {
    method: 'GET',
    path: '/ipam/prefixes/:id/utilization',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixUtilizationSchema, 404: ErrorResponseSchema },
    summary: 'Get prefix utilization details',
    description:
      'Returns address-space utilization for the prefix (assigned, available, and capacity counts plus percent used).',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  allocateNextPrefix: {
    method: 'POST',
    path: '/ipam/prefixes/:id/allocate-prefix',
    pathParams: IdParamSchema,
    body: AllocateNextPrefixRequestSchema,
    responses: {
      ...authedErrorResponses,
      201: PrefixSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Allocate next available child prefix',
    description: 'Carves out the next free child prefix of the requested mask length from within the parent prefix.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  detectPrefixOverlap: {
    method: 'POST',
    path: '/ipam/prefixes/overlap-check',
    body: DetectPrefixOverlapRequestSchema,
    responses: { ...authedErrorResponses, 200: PrefixOverlapResultSchema, 400: ErrorResponseSchema },
    summary: 'Check whether a candidate prefix overlaps',
    description: 'Checks whether a candidate CIDR block overlaps any existing prefix in the same VRF.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getVlan: {
    method: 'GET',
    path: '/ipam/vlans/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: VlanSchema, 404: ErrorResponseSchema },
    summary: 'Get VLAN by ID',
    description: 'Returns a single VLAN by its UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  listVlans: {
    method: 'GET',
    path: '/ipam/vlans',
    query: VlanListQuerySchema,
    responses: { ...authedErrorResponses, 200: VlanListResponseSchema },
    summary: 'List VLANs',
    description:
      "Returns a paginated list of the organization's VLANs (layer-2 segments), optionally filtered by VRF or status.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  createVlan: {
    method: 'POST',
    path: '/ipam/vlans',
    body: CreateVlanRequestSchema,
    responses: {
      ...authedErrorResponses,
      201: VlanSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Create VLAN',
    description: 'Creates a new VLAN (layer-2 segment) with an 802.1Q VLAN ID.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  updateVlan: {
    method: 'PATCH',
    path: '/ipam/vlans/:id',
    pathParams: IdParamSchema,
    body: UpdateVlanRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: VlanSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update VLAN',
    description: "Updates a VLAN's name, VLAN ID, description, status, or VRF assignment.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  archiveVlan: {
    method: 'DELETE',
    path: '/ipam/vlans/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: VlanSchema, 404: ErrorResponseSchema },
    summary: 'Archive VLAN',
    description: 'Soft-deletes (archives) a VLAN by its UUID.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getIpRange: {
    method: 'GET',
    path: '/ipam/ip-ranges/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: IpRangeSchema, 404: ErrorResponseSchema },
    summary: 'Get IP range by ID',
    description: 'Returns a single IP range by its UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  listIpRanges: {
    method: 'GET',
    path: '/ipam/ip-ranges',
    query: IpRangeListQuerySchema,
    responses: { ...authedErrorResponses, 200: IpRangeListResponseSchema },
    summary: 'List IP ranges',
    description:
      "Returns a paginated list of the organization's IP ranges (contiguous address spans), optionally filtered by prefix, VRF, or status.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  createIpRange: {
    method: 'POST',
    path: '/ipam/ip-ranges',
    body: CreateIpRangeRequestSchema,
    responses: {
      ...authedErrorResponses,
      201: IpRangeSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Create IP range',
    description: 'Creates a contiguous span of IP addresses (start–end) within a parent prefix.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  updateIpRange: {
    method: 'PATCH',
    path: '/ipam/ip-ranges/:id',
    pathParams: IdParamSchema,
    body: UpdateIpRangeRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: IpRangeSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update IP range',
    description: "Updates an IP range's start/end bounds, status, purpose, or VRF assignment.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  archiveIpRange: {
    method: 'DELETE',
    path: '/ipam/ip-ranges/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: IpRangeSchema, 404: ErrorResponseSchema },
    summary: 'Archive IP range',
    description: 'Soft-deletes (archives) an IP range by its UUID.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  detectIpRangeOverlap: {
    method: 'POST',
    path: '/ipam/ip-ranges/overlap-check',
    body: DetectIpRangeOverlapRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: IpRangeOverlapResultSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Check whether an IP range overlaps existing ranges',
    description: 'Checks whether a candidate start–end span overlaps any existing IP range in the same prefix and VRF.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getIpAddress: {
    method: 'GET',
    path: '/ipam/ip-addresses/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: IpAddressDetailSchema, 404: ErrorResponseSchema },
    summary: 'Get IP address by ID',
    description:
      'Returns a single IP address with its VRF, interface, device, NAT and tags, plus the prefixes, devices and deployments that reference it.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  listIpAddresses: {
    method: 'GET',
    path: '/ipam/ip-addresses',
    query: IpAddressListQuerySchema,
    responses: { ...authedErrorResponses, 200: IpAddressListResponseSchema },
    summary: 'List IP addresses',
    description:
      "Returns a paginated list of the organization's IP addresses, optionally filtered by VRF, zone, device, interface, prefix, status, NAT inside address or tags.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  createIpAddress: {
    method: 'POST',
    path: '/ipam/ip-addresses',
    body: CreateIpAddressRequestSchema,
    responses: {
      ...authedErrorResponses,
      201: IpAddressReadSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Create IP address',
    description:
      'Creates a new IP address record, optionally with a DNS name, VRF, interface assignment and NAT inside address.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  updateIpAddress: {
    method: 'PATCH',
    path: '/ipam/ip-addresses/:id',
    pathParams: IdParamSchema,
    body: UpdateIpAddressRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: IpAddressReadSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update IP address',
    description:
      "Updates an IP address's status, DNS name, VRF, interface assignment or NAT inside address. An address that is a device's primary or out-of-band IP cannot be unassigned or moved to another device until that slot is cleared (400).",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  archiveIpAddress: {
    method: 'DELETE',
    path: '/ipam/ip-addresses/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: IpAddressSchema, 404: ErrorResponseSchema },
    summary: 'Archive IP address',
    description:
      'Soft-deletes (archives) an IP address by its UUID and clears any device primary or out-of-band IP slot that held it.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixTree: {
    method: 'GET',
    path: '/ipam/prefix-tree',
    query: PrefixTreeQuerySchema,
    responses: { ...authedErrorResponses, 200: PrefixTreeResponseSchema, 400: ErrorResponseSchema },
    summary: 'Get the prefix hierarchy',
    description:
      'Returns the prefixes of a VRF, a zone or one subtree nested by CIDR containment, with utilization and child counts per node. Nodes past the depth limit are omitted; expand them by passing rootId.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  listIpamChangelog: {
    method: 'GET',
    path: '/ipam/changelog',
    query: IpamChangelogQuerySchema,
    responses: { ...authedErrorResponses, 200: IpamChangelogListResponseSchema },
    summary: 'List IPAM change log entries',
    description:
      'Returns a page of the audit change-log of IPAM record mutations, newest first, with the acting user and the changed fields. Filter by table and primary key for one record. Breaking change: this used to return a bare array of entries with a `diff` field and take a `limit` query parameter; it now returns `{ data, meta }`, pages with `page` and `pageSize`, and replaces `diff` with `changes`, `action`, `actor` and `actorType`.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  getPrefixDhcpConfig: {
    method: 'GET',
    path: '/ipam/prefixes/:id/dhcp/config',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixDhcpConfigSchema, 404: ErrorResponseSchema },
    summary: 'Get DHCP config for a prefix',
    description:
      'Returns the stored DHCP policy fields for a prefix (mode, lease TTL, boot target, and custom ' +
      'options). Pools, routers, reservations, next-server, and DNS servers are derived from IPAM at ' +
      'render time (the bridge self-derives next-server/DNS) and are not included here.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  updatePrefixDhcpConfig: {
    method: 'PUT',
    path: '/ipam/prefixes/:id/dhcp/config',
    pathParams: IdParamSchema,
    body: UpdatePrefixDhcpConfigSchema,
    responses: {
      ...authedErrorResponses,
      200: PrefixDhcpConfigSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Update DHCP config for a prefix',
    description:
      'Replaces the stored DHCP policy fields for a prefix. Set dhcpMode to null or OFF to disable DHCP ' +
      'serving. Custom option codes that are reserved or auto-managed by the bridge are rejected with 400.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixDhcpLeases: {
    method: 'GET',
    path: '/ipam/prefixes/:id/dhcp/leases',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: z.array(DhcpLeaseSchema), 404: ErrorResponseSchema },
    summary: 'List active DHCP leases for a prefix',
    description:
      "Returns the bridge's currently-held DHCP leases whose address falls within this prefix, read live " +
      'from the shared lease store. Empty when the prefix has no zone or the bridge has issued no leases.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getZoneDhcpLeases: {
    method: 'GET',
    path: '/zones/:zoneId/dhcp/leases',
    pathParams: z.object({ zoneId: z.string() }),
    responses: { ...authedErrorResponses, 200: z.array(DhcpLeaseSchema), 404: ErrorResponseSchema },
    summary: 'List active DHCP leases for a zone',
    description:
      "Returns every currently-held DHCP lease the zone's bridge has issued, read live from the shared " +
      'lease store — the same records getPrefixDhcpLeases returns, without the per-prefix CIDR filter. ' +
      'For callers that know the zone but not which prefixes it contains.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  revokeZoneDhcpLease: {
    method: 'DELETE',
    path: '/zones/:zoneId/dhcp/leases/:ip',
    pathParams: z.object({
      zoneId: z.string(),
      ip: Ipv4Schema,
    }),
    body: z.void(),
    responses: { ...authedErrorResponses, 200: DhcpLeaseSchema, 404: ErrorResponseSchema },
    summary: 'Revoke a DHCP lease',
    description:
      'Drops the lease on this address: removes it from the shared lease store and queues a ' +
      'revocation the bridge applies on its next reconcile, so a running DHCP server also ' +
      'releases it from memory. Returns the lease that was removed, or 404 if the address was ' +
      'not leased. A client that later requests the address is treated as new and re-allocated.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixDhcpReservations: {
    method: 'GET',
    path: '/ipam/prefixes/:id/dhcp/reservations',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: z.array(DhcpReservationSchema), 404: ErrorResponseSchema },
    summary: 'List derived DHCP reservations for a prefix',
    description:
      'Returns the read-only DHCP reservations derived from device-interface IPs within this prefix (the ' +
      'same source the bridge renders into its DHCP atom), each carrying deviceId/interfaceId so the UI can ' +
      'link through to device management. Reservations are derived, never edited here.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixDhcpServing: {
    method: 'GET',
    path: '/ipam/prefixes/:id/dhcp/serving',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: PrefixDhcpServingSchema, 404: ErrorResponseSchema },
    summary: 'Resolve derived DHCP serving addresses for a prefix',
    description:
      'Returns the read-only next-server and DNS server addresses the bridge will use when serving DHCP ' +
      'for this prefix, derived from the VRRP VIP (if assigned) or the bridge NIC IPs within the prefix. ' +
      'Computed on demand — never stored or editable here.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getPrefixBootReadiness: {
    method: 'GET',
    path: '/ipam/prefixes/:id/boot-readiness',
    pathParams: IdParamSchema,
    query: PrefixBootReadinessQuerySchema,
    responses: { ...authedErrorResponses, 200: PrefixBootReadinessSchema, 404: ErrorResponseSchema },
    summary: 'Check whether hub data lets a machine network-boot on this prefix',
    description:
      'Answers the boot-readiness checks the hub can settle from its own records — a DHCP mode that builds a ' +
      'subnet, an iPXE build target, a proxy allowlist that admits the MAC, and one device owning both the PXE ' +
      'MAC and the BMC address — and returns one finding per failed check, using the same PXE-nnn codes the ' +
      'bridge reports. An empty list means hub data blocks nothing; it is not a statement about the bridge.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
});
