import type { ApiKey, User } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type ApiKeyField = ModelFieldPaths<ApiKey, { user: User }>;

export const apiKeysPaginationConfig = createPaginationConfig<ApiKeyField>({
  searchableFields: ['name', 'user.email', 'user.name'],
  filterFields: {
    createdByEmail: 'user.email',
  },
  sortableFields: {
    name: 'name',
    createdAt: 'createdAt',
    expiresAt: 'expiresAt',
  },
  defaultSort: [{ field: 'createdAt', direction: 'desc' }],
  advancedFilterFields: {
    // `name` is nullable, so `neq` must keep unnamed keys that SQL NOT ILIKE would drop.
    name: { prismaField: 'name', type: 'string', nullable: true },
    createdByEmail: { prismaField: 'user.email', type: 'string' },
  },
});
