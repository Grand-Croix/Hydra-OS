import type { Member, User } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type ServiceUserMemberField = ModelFieldPaths<Member, { user: User }>;

export const serviceUsersPaginationConfig = createPaginationConfig<ServiceUserMemberField>({
  searchableFields: ['user.name'],
  sortableFields: {
    name: 'user.name',
    createdAt: 'user.createdAt',
  },
  defaultSort: [{ field: 'createdAt', direction: 'desc' }],
});
