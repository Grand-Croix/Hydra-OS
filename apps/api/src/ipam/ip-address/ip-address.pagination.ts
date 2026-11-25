import { createPaginationConfig } from '@repo/database/pagination';

export const ipAddressPaginationConfig = createPaginationConfig<
  'address' | 'status' | 'dnsName' | 'vrfId' | 'createdAt'
>({
  searchableFields: ['address', 'dnsName'],
  filterFields: {
    vrfId: 'vrfId',
    status: 'status',
  },
  sortableFields: {
    address: 'address',
    status: 'status',
    dnsName: { field: 'dnsName', nullsLast: true },
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'address', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    vrf: { prismaField: 'vrf.name', type: 'string', optionalRelation: true },
    zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
    device: { prismaField: 'device.name', type: 'string', optionalRelation: true },
    prefix: { prismaField: 'parentPrefix.prefix', type: 'string', optionalRelation: true },
    status: { prismaField: 'status', type: 'enum' },
  },
});
