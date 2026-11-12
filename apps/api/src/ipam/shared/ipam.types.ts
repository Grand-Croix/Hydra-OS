import {
  AssignedObjectType,
  IpamRole,
  IpRangeStatus,
  IpStatus,
  PrefixStatus,
  Vlan,
  VlanStatus,
  Vrf,
} from '@repo/api-client';

interface PrefixRow {
  id: string;
  prefix: string;
  status: PrefixStatus;
  role: IpamRole | null;
  zoneId: string | null;
  organizationId: string;
  vrfId: string | null;
  parentId: string | null;
  vlanId: string | null;
  gatewayIpId: string | null;
  vrrpVipId: string | null;
  prefixRoleId: string | null;
  bondParameters: Record<string, unknown> | null;
  description: string | null;
  associatedPrefixId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface IpAddressRow {
  id: string;
  address: string;
  status: IpStatus;
  dnsName: string | null;
  organizationId: string;
  vrfId: string | null;
  assignedObjectType: AssignedObjectType | null;
  assignedObjectId: string | null;
  interfaceId: string | null;
  natInsideId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface PrefixOverlapRow {
  id: string;
  prefix: string;
}

interface VlanRow {
  id: string;
  name: string;
  vid: number;
  description: string | null;
  status: VlanStatus;
  role: IpamRole | null;
  tagServers: boolean;
  tagBridges: boolean;
  organizationId: string;
  vrfId: string | null;
  zoneId: string | null;
  vlanGroupId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

type VlanState = Omit<Vlan, 'vrf' | 'zone' | 'vlanGroup' | 'prefixCount' | 'tags'>;

type VrfState = Omit<
  Vrf,
  'organization' | 'zone' | 'prefixCount' | 'vlanCount' | 'ipAddressCount' | 'ipRangeCount' | 'tags'
>;

interface IpRangeRow {
  id: string;
  start: string;
  end: string;
  status: IpRangeStatus;
  purpose: string | null;
  organizationId: string;
  prefixId: string;
  vrfId: string | null;
  zoneId: string | null;
  roleId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface IpRangeReadRow extends IpRangeRow {
  prefix: string;
  vrfName: string | null;
  zoneName: string | null;
  roleName: string | null;
  usedCount: number;
}

interface PrefixReadRow extends PrefixRow {
  vrfName: string | null;
  zoneName: string | null;
  vlanName: string | null;
  prefixRoleName: string | null;
  parentPrefixId: string | null;
  parentPrefix: string | null;
  associatedPrefix: string | null;
  gatewayIpAddress: string | null;
  vrrpVipAddress: string | null;
  usedCount: number;
  childCount: number;
  ipRangeCount: number;
}

interface IpRangeOverlapRow {
  id: string;
  start: string;
  end: string;
}

interface PrefixUtilizationRow {
  prefixId: string;
  prefix: string;
  family: number;
  poolCapacity: bigint | number;
  assignedIps: bigint | number;
}

export type {
  IpAddressRow,
  IpRangeOverlapRow,
  IpRangeReadRow,
  IpRangeRow,
  PrefixOverlapRow,
  PrefixReadRow,
  PrefixRow,
  PrefixUtilizationRow,
  VlanRow,
  VlanState,
  VrfState,
};
