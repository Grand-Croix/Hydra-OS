import type { Notification } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type NotificationField = ModelFieldPaths<Notification>;

// Newest first, with id as the unique tie-breaker so offset pages never skip or repeat a row.
export const notificationsPaginationConfig = createPaginationConfig<NotificationField>({
  searchableFields: ['title', 'body'],
  sortableFields: {
    createdAt: 'createdAt',
  },
  defaultSort: [
    { field: 'createdAt', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
  defaultPageSize: 20,
});
