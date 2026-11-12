import type { BgpSession, Device } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type BgpSessionField = ModelFieldPaths<BgpSession, { device: Device }>;

export const bgpSessionPaginationConfig = createPaginationConfig<BgpSessionField>({
  searchableFields: ['name', 'description'],
  filterFields: {
    deviceId: 'deviceId',
    zoneId: 'device.zoneId',
    asnId: ['localAsnId', 'remoteAsnId'],
    addressId: ['localAddressId', 'remoteAddressId'],
    peerGroupId: 'peerGroupId',
    prefixListId: ['prefixListInId', 'prefixListOutId'],
    circuitId: 'circuitId',
    status: 'status',
  },
  sortableFields: {
    name: 'name',
    status: 'status',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    device: { prismaField: 'device.name', type: 'string', optionalRelation: true },
    zone: { prismaField: 'device.zone.name', type: 'string', optionalRelation: true },
    localAsn: { prismaField: 'localAsn.asn', type: 'number', optionalRelation: true },
    remoteAsn: { prismaField: 'remoteAsn.asn', type: 'number', optionalRelation: true },
    peerGroup: { prismaField: 'peerGroup.name', type: 'string', optionalRelation: true },
    circuit: { prismaField: 'circuit.cid', type: 'string', optionalRelation: true },
    status: { prismaField: 'status', type: 'enum' },
  },
});
