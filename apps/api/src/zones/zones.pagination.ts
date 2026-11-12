import type { PaginationConfig } from '@repo/database/pagination';

export const zonesPaginationConfig: PaginationConfig = {
  searchableFields: ['name'],
  filterFields: {},
  sortableFields: {
    name: 'name',
    region: 'region.name',
    deviceCount: 'deviceCount',
    rackCount: 'rackCount',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  advancedFilterFields: {
    name: { prismaField: 'name', type: 'string' },
    region: { prismaField: 'region.name', type: 'string', optionalRelation: true },
  },
};
