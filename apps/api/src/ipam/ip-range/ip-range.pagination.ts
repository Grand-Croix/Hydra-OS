import { createPaginationConfig } from '@repo/database/pagination';

export const ipRangePaginationConfig = createPaginationConfig<
  'start' | 'end' | 'purpose' | 'status' | 'prefixId' | 'vrfId' | 'zoneId' | 'roleId' | 'createdAt'
>({
  searchableFields: ['start', 'end', 'purpose'],
  filterFields: { prefixId: 'prefixId', vrfId: 'vrfId', zoneId: 'zoneId', roleId: 'roleId', status: 'status' },
  sortableFields: { start: 'start', end: 'end', status: 'status', createdAt: 'createdAt' },
  defaultSort: [{ field: 'start', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    prefix: { prismaField: 'prefix.prefix', type: 'string' },
    vrf: { prismaField: 'vrf.name', type: 'string', optionalRelation: true },
    zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
    role: { prismaField: 'role.name', type: 'string', optionalRelation: true },
    status: { prismaField: 'status', type: 'enum' },
  },
});

export const ipRangeRelationAliases = { prefix: 'p', vrf: 'v', zone: 'z', role: 'role' };
