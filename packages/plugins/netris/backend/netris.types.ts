import { z } from 'zod';

const TenantSchema = z.object({
  id: z.number(),
  tenant_id: z.number(),
  name: z.string(),
  permission: z.string(),
});

const UserOptionsSchema = z.object({
  topology: z.object({
    site: z.array(z.number()),
  }),
  aclShowReverse: z.boolean(),
});

const UserDataSchema = z.object({
  user_id: z.number(),
  login: z.string(),
  name: z.string(),
  email: z.string(),
  role_id: z.number().nullable(),
  perm_id: z.number(),
  mandatoryPasswordChange: z.boolean(),
  read_only_permissions: z.array(z.unknown()),
  hidden_sections: z.array(z.unknown()),
  external_acl: z.boolean(),
  options: UserOptionsSchema,
  current_tenant: z.number(),
  current_tenant_name: z.string(),
  tenants: z.array(TenantSchema),
});

const NetrisResponseMetaSchema = z.object({
  apiVersion: z.string(),
  statusCode: z.number(),
  cookie: z.string(),
});

export const NetrisLoginResponseSchema = z.object({
  data: UserDataSchema,
  errors: z.unknown().nullable(),
  message: z.string(),
  isSuccess: z.boolean(),
  meta: NetrisResponseMetaSchema,
});

export type NetrisLoginResponse = z.infer<typeof NetrisLoginResponseSchema>;
export type NetrisUserData = z.infer<typeof UserDataSchema>;
export type NetrisTenant = z.infer<typeof TenantSchema>;
export type NetrisResponseMeta = z.infer<typeof NetrisResponseMetaSchema>;

const NetrisListResponseMetaSchema = z.object({
  apiVersion: z.string(),
  statusCode: z.number(),
});

function createNetrisListResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    data: z.array(itemSchema),
    statusCode: z.number().optional(),
    status: z.number().optional(),
    error: z.number().optional(),
    message: z.string(),
    errors: z.unknown().nullable(),
    isSuccess: z.boolean(),
    meta: NetrisListResponseMetaSchema,
  });
}

const NetrisTenantListItemSchema = z.object({
  id: z.number(),
  tenant_id: z.number(),
  name: z.string(),
  description: z.string(),
  create_date: z.number(),
  modified_date: z.number(),
});

export const NetrisTenantsListResponseSchema = createNetrisListResponseSchema(NetrisTenantListItemSchema);

export type NetrisTenantsListResponse = z.infer<typeof NetrisTenantsListResponseSchema>;
export type NetrisTenantListItem = z.infer<typeof NetrisTenantListItemSchema>;

const NetrisTenantReferenceSchema = z.object({
  id: z.number(),
  name: z.string(),
});

const NetrisVpcSchema = z.object({
  id: z.number(),
  name: z.string(),
  adminTenant: NetrisTenantReferenceSchema,
  guestTenant: z.array(NetrisTenantReferenceSchema),
  tags: z.array(z.unknown()),
  vni: z.number(),
  createdDate: z.number().optional(),
  modifiedDate: z.number().optional(),
  isDefault: z.boolean(),
  isSystem: z.boolean(),
});

export const NetrisVpcListResponseSchema = createNetrisListResponseSchema(NetrisVpcSchema);

export type NetrisVpcListResponse = z.infer<typeof NetrisVpcListResponseSchema>;
export type NetrisVpc = z.infer<typeof NetrisVpcSchema>;
export type NetrisTenantReference = z.infer<typeof NetrisTenantReferenceSchema>;

export const NetrisDeleteVpcResponseSchema = z.object({
  data: z.array(NetrisVpcSchema.or(z.object({}).passthrough())),
  errors: z.record(z.string(), z.string()).or(z.object({})),
  message: z.string(),
  isSuccess: z.boolean(),
  meta: NetrisListResponseMetaSchema,
});

export type NetrisDeleteVpcResponse = z.infer<typeof NetrisDeleteVpcResponseSchema>;

const NetrisVpcReferenceSchema = z.object({
  id: z.number(),
  name: z.string(),
});

export const NetrisCreateAllocationRequestSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  tenant: NetrisTenantReferenceSchema,
  prefix: z.string(),
  vpc: NetrisVpcReferenceSchema,
});

export const NetrisCreateAllocationResponseSchema = z.object({
  id: z.number(),
});

export type NetrisCreateAllocationRequest = z.infer<typeof NetrisCreateAllocationRequestSchema>;
export type NetrisCreateAllocationResponse = z.infer<typeof NetrisCreateAllocationResponseSchema>;
export type NetrisVpcReference = z.infer<typeof NetrisVpcReferenceSchema>;

const NetrisSiteReferenceSchema = z.object({
  id: z.number(),
  name: z.string(),
});

export const NetrisCreateSubnetRequestSchema = z.object({
  name: z.string(),
  vpc: NetrisVpcReferenceSchema,
  description: z.string().optional(),
  tenant: NetrisTenantReferenceSchema,
  sites: z.array(NetrisSiteReferenceSchema),
  purpose: z.string(),
  prefix: z.string(),
  defaultGateway: z.string(),
  globalRouting: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
});

export const NetrisCreateSubnetResponseSchema = z.object({
  id: z.number(),
});

export type NetrisCreateSubnetRequest = z.infer<typeof NetrisCreateSubnetRequestSchema>;
export type NetrisCreateSubnetResponse = z.infer<typeof NetrisCreateSubnetResponseSchema>;
export type NetrisSiteReference = z.infer<typeof NetrisSiteReferenceSchema>;

export const NetrisUpdateSubnetRequestSchema = z.object({
  name: z.string().optional(),
  vpc: NetrisVpcReferenceSchema.optional(),
  description: z.string().optional(),
  tenant: NetrisTenantReferenceSchema.optional(),
  sites: z.array(NetrisSiteReferenceSchema).optional(),
  purpose: z.string().optional(),
  prefix: z.string().optional(),
  defaultGateway: z.string().optional(),
  globalRouting: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
});

export type NetrisUpdateSubnetRequest = z.infer<typeof NetrisUpdateSubnetRequestSchema>;

const NetrisSubnetVpcSchema = z.object({
  id: z.number(),
  name: z.string(),
  isDefault: z.boolean(),
  isSystem: z.boolean(),
});

const NetrisSubnetInfoSchema = z.object({
  prefix: z.string(),
  length: z.number(),
});

// passthrough: ensureZoneSite PUTs the parsed subnet back, so fields not listed here (tags, ...) must survive.
const NetrisSubnetSchema = z
  .object({
    id: z.number(),
    vpc: NetrisSubnetVpcSchema,
    parentID: z.number(),
    allocationID: z.number(),
    name: z.string(),
    description: z.string(),
    tenant: NetrisTenantReferenceSchema,
    sites: z.array(NetrisSiteReferenceSchema),
    ipFamily: z.string(),
    purpose: z.string(),
    readonly: z.string(),
    prefix: z.string(),
    subnet: NetrisSubnetInfoSchema,
    defaultGateway: z.string(),
    type: z.string(),
    globalRouting: z.boolean(),
    children: z.array(z.unknown()),
    createdDate: z.number().optional(),
    modifiedDate: z.number().optional(),
  })
  .passthrough();

export const NetrisSubnetListResponseSchema = createNetrisListResponseSchema(NetrisSubnetSchema);
export const NetrisVnetSchema = NetrisSubnetSchema;

export type NetrisSubnet = z.infer<typeof NetrisSubnetSchema>;
export type NetrisSubnetListResponse = z.infer<typeof NetrisSubnetListResponseSchema>;
export type NetrisVnet = z.infer<typeof NetrisVnetSchema>;

export type NetrisSubnetQueryParams = {
  filterByVpc?: number;
};

const NetrisVnetDhcpOptionSetSchema = z.object({
  id: z.number(),
  name: z.string(),
});

const NetrisVnetDhcpSchema = z.object({
  start: z.string(),
  end: z.string(),
  optionSet: NetrisVnetDhcpOptionSetSchema.optional(),
});

const NetrisVnetGatewaySchema = z.object({
  prefix: z.string(),
  vlan: z.number().optional(),
  dhcpEnabled: z.boolean().optional(),
  dhcp: NetrisVnetDhcpSchema.optional(),
});

const NetrisVnetPortSchema = z.object({
  id: z.number(),
  state: z.string().optional(),
  vlan: z.string().optional(),
  accessMode: z.boolean().optional(),
  ipv4: z.string().optional(),
  ipv6: z.string().optional(),
});

const NetrisVnetDhcpRelaySchema = z.object({
  enabled: z.boolean(),
  vpc: NetrisVpcReferenceSchema.optional(),
  primaryAddr: z.string().optional(),
  secondaryAddr: z.string().optional(),
});

const NetrisVnetPortTagSchema = z.object({
  name: z.string(),
  accessMode: z.boolean().optional(),
});

export const NetrisCreateVnetRequestSchema = z.object({
  name: z.string(),
  vpc: NetrisVpcReferenceSchema,
  tenant: NetrisTenantReferenceSchema,
  sites: z.array(NetrisSiteReferenceSchema),
  vlan: z.union([z.string(), z.number()]).optional(),
  guestTenants: z.array(NetrisTenantReferenceSchema).optional(),
  state: z.string().optional(),
  provisioning: z.boolean().optional(),
  vlanAware: z.boolean().optional(),
  l3vpn: z.boolean().optional(),
  customAnycastMac: z.string().optional(),
  nativeVlan: z.string().optional(),
  vlans: z.string().optional(),
  dhcpRelay: NetrisVnetDhcpRelaySchema.optional(),
  gateways: z.array(NetrisVnetGatewaySchema).optional(),
  ports: z.array(NetrisVnetPortSchema).optional(),
  tags: z.array(z.string()).optional(),
  portTags: z.array(NetrisVnetPortTagSchema).optional(),
});

export const NetrisUpdateVnetRequestSchema = z.object({
  name: z.string().optional(),
  vpc: NetrisVpcReferenceSchema.optional(),
  tenant: NetrisTenantReferenceSchema.optional(),
  sites: z.array(NetrisSiteReferenceSchema).optional(),
  vlan: z.union([z.string(), z.number()]).optional(),
  guestTenants: z.array(NetrisTenantReferenceSchema).optional(),
  state: z.string().optional(),
  provisioning: z.boolean().optional(),
  vlanAware: z.boolean().optional(),
  l3vpn: z.boolean().optional(),
  customAnycastMac: z.string().optional(),
  nativeVlan: z.string().optional(),
  vlans: z.string().optional(),
  dhcpRelay: NetrisVnetDhcpRelaySchema.optional(),
  gateways: z.array(NetrisVnetGatewaySchema).optional(),
  ports: z.array(NetrisVnetPortSchema).optional(),
  tags: z.array(z.string()).optional(),
  portTags: z.array(NetrisVnetPortTagSchema).optional(),
});

const NetrisCreateVnetResponseDataSchema = z.object({
  id: z.number().optional(),
});

export const NetrisCreateVnetResponseSchema = z.object({
  data: z.array(NetrisCreateVnetResponseDataSchema),
  errors: z.unknown().nullable(),
  message: z.string(),
  isSuccess: z.boolean(),
  meta: NetrisListResponseMetaSchema,
});

export type NetrisCreateVnetRequest = z.infer<typeof NetrisCreateVnetRequestSchema>;
export type NetrisUpdateVnetRequest = z.infer<typeof NetrisUpdateVnetRequestSchema>;
export type NetrisCreateVnetResponse = z.infer<typeof NetrisCreateVnetResponseSchema>;
export type NetrisVnetGateway = z.infer<typeof NetrisVnetGatewaySchema>;
export type NetrisVnetPort = z.infer<typeof NetrisVnetPortSchema>;
export type NetrisVnetDhcpRelay = z.infer<typeof NetrisVnetDhcpRelaySchema>;

export const NetrisDeleteResponseSchema = z.object({
  data: z.array(z.object({}).passthrough()),
  errors: z.record(z.string(), z.string()).or(z.object({})),
  message: z.string(),
  isSuccess: z.boolean(),
  meta: NetrisListResponseMetaSchema,
});

export type NetrisDeleteResponse = z.infer<typeof NetrisDeleteResponseSchema>;

export const NetrisPortSchema = z.object({
  id: z.number(),
  ifName: z.string(),
  description: z.string(),
  present: z.number(),
  switchName: z.string(),
  status: z.object({
    value: z.string(),
    label: z.string(),
  }),
  speed: z.string(),
  desiredSpeed: z.string(),
  transceiver: z.string(),
  mtu: z.number(),
  lacp: z.string(),
  mclagId: z.number(),
  adminDown: z.string(),
  autoNeg: z.string(),
  duplex: z.string(),
  siteVlanRange: z.string(),
  _port: z.string(),
  portIndex: z.number(),
  port: z.string(),
  extension: z.number(),
  parentPort: z.number(),
  breakout: z.string(),
  breakIndex: z.number(),
  linkTraining: z.string(),
  switchPlatform: z.string(),
  switchAddr: z.string(),
  agg_slaves_label: z.string(),
  in_agg_label: z.string(),
  portReservationCount: z.number(),
  name: z.string(),
  shortName: z.string(),
  info: z.object({
    port: z.string(),
    ifName: z.string(),
  }),
  tenant: z.object({
    id: z.number(),
    name: z.string(),
  }),
  site: z.object({
    id: z.number(),
    name: z.string(),
    vlanRange: z.string(),
    vlanRangeStart: z.number(),
    vlanRangeEnd: z.number(),
  }),
  switch: z.object({
    id: z.number(),
    name: z.string(),
    type: z.string(),
    platform: z.string(),
    mainAddress: z.string(),
  }),
  inUse: z.boolean(),
  slavePorts: z.array(z.unknown()),
  stateInHierarchy: z.object({
    extensionsParent: z.number(),
    extended: z.number(),
    breakout: z.boolean(),
    breakoutChild: z.boolean(),
    lagMember: z.boolean(),
    aggregated: z.boolean(),
  }),
  bgp: z.object({
    state: z.string(),
    prefix: z.string(),
    time: z.string(),
  }),
  sortIndexAsc: z.string(),
  sortIndexDesc: z.string(),
  createdDate: z.number().optional(),
  modifiedDate: z.number().optional(),
});

export const NetrisPortListResponseSchema = createNetrisListResponseSchema(NetrisPortSchema);

export type NetrisPort = z.infer<typeof NetrisPortSchema>;
export type NetrisPortListResponse = z.infer<typeof NetrisPortListResponseSchema>;

export type NetrisPortQueryParams = {
  filterSwitchName?: string;
  filterPort?: string;
  filterInUse?: string;
  filterDescription?: string;
  filterTenant?: string;
  filterStatus?: string[];
  filterSpeed?: string;
  filterTransceiver?: string;
  filterMtu?: string;
  filterSite?: string;
  filterBreakout?: string;
  filterBySites?: number[];
  switchID?: number;
  order?: string;
  limit?: string;
  page?: string;
};

const NetrisServerLinkEndpointSchema = z.object({
  id: z.number(),
  name: z.string(),
});

const NetrisServerLinkSchema = z.object({
  local: NetrisServerLinkEndpointSchema,
  remote: NetrisServerLinkEndpointSchema,
});

export const NetrisUpdateServerRequestSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  asn: z.union([z.string(), z.number()]).optional(),
  mainAddress: z.string().optional(),
  mgmtAddress: z.string().optional(),
  customData: z.string().optional(),
  srvRole: z.unknown().nullable().optional(),
  tags: z.array(z.string()).optional(),
  links: z.array(NetrisServerLinkSchema).optional(),
});

export const NetrisUpdateServerResponseSchema = z.object({
  data: z.object({
    id: z.number(),
  }),
  errors: z.record(z.string(), z.string()).or(z.object({})),
  message: z.string(),
  isSuccess: z.boolean(),
  meta: NetrisListResponseMetaSchema,
});

export type NetrisUpdateServerRequest = z.infer<typeof NetrisUpdateServerRequestSchema>;
export type NetrisUpdateServerResponse = z.infer<typeof NetrisUpdateServerResponseSchema>;
export type NetrisServerLink = z.infer<typeof NetrisServerLinkSchema>;
export type NetrisServerLinkEndpoint = z.infer<typeof NetrisServerLinkEndpointSchema>;

// Servers come back with a null-field nos object ({"id":null,"name":null,"tag":null}),
// only switches carry a populated one; nothing here reads it, so accept both shapes.
const NetrisHardwareNosSchema = z
  .object({
    id: z.number().nullable(),
    name: z.string().nullable(),
    tag: z.string().nullable(),
  })
  .nullable();

const NetrisHardwareProfileSchema = z.object({
  id: z.number(),
  name: z.string(),
});

// passthrough: the VNet assign/reset PUTs the parsed server back, so fields not listed here (customData, ...) must survive.
const NetrisHardwareSchema = z
  .object({
    id: z.number(),
    name: z.string(),
    description: z.string(),
    type: z.string(),
    status: z.string(),
    nos: NetrisHardwareNosSchema,
    mainAddress: z.string(),
    mgmtAddress: z.string(),
    macAddress: z.string().nullable(),
    portCount: z.number(),
    asn: z.union([z.string(), z.number()]).nullable(),
    tenant: NetrisTenantReferenceSchema,
    site: NetrisSiteReferenceSchema,
    profile: NetrisHardwareProfileSchema.nullable(),
    links: z.array(NetrisServerLinkSchema),
    sgFlavor: z.unknown().nullable(),
    sgRole: z.unknown().nullable(),
    srvRole: z.unknown().nullable(),
    createdDate: z.number().optional(),
    modifiedDate: z.number().optional(),
    tags: z.array(z.string()),
  })
  .passthrough();

// The controller returns the single hardware as a bare object under `data`
// (the list endpoint returns an array); normalize to an array for callers.
export const NetrisGetHardwareResponseSchema = z
  .object({
    data: NetrisHardwareSchema.nullish(),
    errors: z.record(z.string(), z.string()).or(z.object({})).nullable(),
    message: z.string(),
    isSuccess: z.boolean(),
    meta: NetrisListResponseMetaSchema,
  })
  .transform((r) => ({ ...r, data: r.data ? [r.data] : [] }));

export type NetrisHardware = z.infer<typeof NetrisHardwareSchema>;
export type NetrisGetHardwareResponse = z.infer<typeof NetrisGetHardwareResponseSchema>;

const NetrisNatPortGroupSchema = z.object({
  id: z.number(),
  name: z.string(),
  ports: z.array(z.string()).optional(),
});

export const NetrisCreateNatRuleRequestSchema = z.object({
  name: z.string(),
  site: NetrisSiteReferenceSchema,
  vpc: NetrisVpcReferenceSchema,
  state: z.enum(['enabled', 'disabled']),
  action: z.enum(['SNAT', 'DNAT', 'MASQUERADE']),
  protocol: z.enum(['all', 'TCP', 'UDP', 'ICMP']),
  sourceAddress: z.string(),
  sourcePort: z.string().optional(),
  destinationAddress: z.string(),
  destinationPort: z.string().optional(),
  dnatToIP: z.string().optional(),
  dnatToPort: z.number().optional(),
  snatToIP: z.string().optional(),
  snatToPort: z.number().optional(),
  portGroup: NetrisNatPortGroupSchema.optional(),
  pool: z.boolean().optional(),
  comment: z.string().optional(),
});

export type NetrisCreateNatRuleRequest = z.infer<typeof NetrisCreateNatRuleRequestSchema>;
export type NetrisNatPortGroup = z.infer<typeof NetrisNatPortGroupSchema>;

const NetrisAclPortGroupSchema = z
  .object({
    id: z.number(),
    name: z.string(),
  })
  .nullable();

export const NetrisCreateAclRequestSchema = z.object({
  name: z.string(),
  vpc: NetrisVpcReferenceSchema,
  comment: z.string().optional(),
  action: z.enum(['permit', 'deny']),
  dst_port_from: z.number().optional(),
  dst_port_group: NetrisAclPortGroupSchema.optional(),
  dst_port_to: z.number().optional(),
  dst_prefix: z.string(),
  established: z.number().optional(),
  icmp_type: z.number().optional(),
  proto: z.enum(['tcp', 'udp', 'icmp', 'all']),
  reverse: z.enum(['yes', 'no']).optional(),
  src_port_from: z.number().optional(),
  src_port_group: NetrisAclPortGroupSchema.optional(),
  src_port_to: z.number().optional(),
  src_prefix: z.string(),
  valid_until: z.string().optional(),
});

export type NetrisCreateAclRequest = z.infer<typeof NetrisCreateAclRequestSchema>;
export type NetrisAclPortGroup = z.infer<typeof NetrisAclPortGroupSchema>;
