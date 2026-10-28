import type { IpamPrefixVlanRole } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

export const ipamRolePaginationConfig = createPaginationConfig<ModelFieldPaths<IpamPrefixVlanRole>>({
  searchableFields: ['name', 'slug', 'description'],
  sortableFields: { name: 'name', slug: 'slug', weight: 'weight', createdAt: 'createdAt' },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
});
