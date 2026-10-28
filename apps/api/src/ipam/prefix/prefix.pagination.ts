import { createPaginationConfig } from '@repo/database/pagination';

export const prefixPaginationConfig = createPaginationConfig<
  'prefix' | 'description' | 'status' | 'vrfId' | 'parentId' | 'vlanId' | 'prefixRoleId' | 'createdAt'
>({
  searchableFields: ['prefix', 'description'],
  filterFields: {
    vrfId: 'vrfId',
    status: 'status',
    parentId: 'parentId',
    vlanId: 'vlanId',
    prefixRoleId: 'prefixRoleId',
  },
  sortableFields: { prefix: 'prefix', status: 'status', createdAt: 'createdAt' },
  defaultSort: [{ field: 'prefix', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    vrf: { prismaField: 'vrf.name', type: 'string', optionalRelation: true },
    zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
    vlan: { prismaField: 'vlan.name', type: 'string', optionalRelation: true },
    role: { prismaField: 'role.name', type: 'string', optionalRelation: true },
    status: { prismaField: 'status', type: 'enum' },
  },
});

export const prefixRelationAliases = { vrf: 'v', zone: 'z', vlan: 'vlan', role: 'role' };
