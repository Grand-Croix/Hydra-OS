import type { Provider } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type ProviderField = ModelFieldPaths<Provider>;

export const providerPaginationConfig = createPaginationConfig<ProviderField>({
  searchableFields: ['name', 'slug'],
  sortableFields: {
    name: 'name',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
});
