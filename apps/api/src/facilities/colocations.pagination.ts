import type { Colocation } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type ColocationField = ModelFieldPaths<Colocation>;

export const colocationsPaginationConfig = createPaginationConfig<ColocationField>({
  searchableFields: ['name'],
  filterFields: {},
  sortableFields: {
    name: 'name',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
});
