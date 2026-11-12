import type { PrefixList } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type PrefixListField = ModelFieldPaths<PrefixList>;

export const prefixListPaginationConfig = createPaginationConfig<PrefixListField>({
  searchableFields: ['name', 'description'],
  filterFields: {
    family: 'family',
  },
  sortableFields: {
    name: 'name',
    family: 'family',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
  advancedFilterFields: {
    family: { prismaField: 'family', type: 'string' },
  },
});
