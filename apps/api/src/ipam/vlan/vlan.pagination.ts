import { createPaginationConfig } from '@repo/database/pagination';

export const vlanPaginationConfig = createPaginationConfig<
  'vid' | 'name' | 'description' | 'status' | 'role' | 'vrfId' | 'zoneId' | 'vlanGroupId' | 'createdAt'
>({
  searchableFields: ['name', 'description'],
  numericSearchFields: ['vid'],
  filterFields: { vrfId: 'vrfId', zoneId: 'zoneId', vlanGroupId: 'vlanGroupId', role: 'role', status: 'status' },
  sortableFields: { vid: 'vid', name: 'name', status: 'status', createdAt: 'createdAt' },
  defaultSort: [
    { field: 'vid', direction: 'asc' },
    { field: 'name', direction: 'asc' },
  ],
  defaultPageSize: 50,
  advancedFilterFields: {
    zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
    vlanGroup: { prismaField: 'vlanGroup.name', type: 'string', optionalRelation: true },
    vrf: { prismaField: 'vrf.name', type: 'string', optionalRelation: true },
    status: { prismaField: 'status', type: 'enum' },
    role: { prismaField: 'role', type: 'enum' },
  },
});

export const vlanRelationAliases = { zone: 'z', vlanGroup: 'g', vrf: 'f' };
