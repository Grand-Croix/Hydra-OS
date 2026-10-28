import type { VlanGroup, Zone } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

export const vlanGroupPaginationConfig = createPaginationConfig<ModelFieldPaths<VlanGroup, { zone: Zone }>>({
  searchableFields: ['name', 'description'],
  filterFields: { zoneId: 'zoneId' },
  sortableFields: { name: 'name', minVid: 'minVid', maxVid: 'maxVid', createdAt: 'createdAt' },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
  },
});
