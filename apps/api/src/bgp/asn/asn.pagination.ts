import type { Asn } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

export const asnPaginationConfig = createPaginationConfig<ModelFieldPaths<Asn>>({
  searchableFields: ['description'],
  numericSearchFields: ['asn'],
  sortableFields: { asn: 'asn', createdAt: 'createdAt' },
  defaultSort: [{ field: 'asn', direction: 'asc' }],
  defaultPageSize: 50,
});
