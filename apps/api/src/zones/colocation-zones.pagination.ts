import type { Zone } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type ZoneField = ModelFieldPaths<Zone>;

export const colocationZonesPaginationConfig = createPaginationConfig<ZoneField>({
  searchableFields: ['name'],
  filterFields: {},
  sortableFields: {
    name: 'name',
    createdAt: 'createdAt',
  },
  // `name` is not unique; `id` keeps offset pages from skipping or repeating rows.
  defaultSort: [
    { field: 'name', direction: 'asc' },
    { field: 'id', direction: 'asc' },
  ],
});
