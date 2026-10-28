import type { BgpPeerGroup } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';

type BgpPeerGroupField = ModelFieldPaths<BgpPeerGroup>;

export const bgpPeerGroupPaginationConfig = createPaginationConfig<BgpPeerGroupField>({
  searchableFields: ['name', 'description'],
  sortableFields: {
    name: 'name',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  defaultPageSize: 50,
});
