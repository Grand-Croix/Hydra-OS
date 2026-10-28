import type { Facility } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type FacilityField = ModelFieldPaths<Facility>;

export const facilitiesPaginationConfig = createPaginationConfig<FacilityField>({
  searchableFields: ['name', 'operator'],
  filterFields: {},
  sortableFields: {
    name: 'name',
    operator: 'operator',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
});
