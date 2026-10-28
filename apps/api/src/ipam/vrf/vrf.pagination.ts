import type { Vrf, Zone } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

export const vrfPaginationConfig = createPaginationConfig<ModelFieldPaths<Vrf, { zone: Zone }>>({
  searchableFields: ['name', 'rd', 'description'],
  filterFields: { zoneId: 'zoneId' },
  sortableFields: { name: 'name', rd: { field: 'rd', nullsLast: true }, createdAt: 'createdAt' },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    zone: { prismaField: 'zone.name', type: 'string', optionalRelation: true },
  },
});
