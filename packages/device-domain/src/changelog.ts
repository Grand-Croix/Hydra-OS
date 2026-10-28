import { type Changelog, Prisma, type RequestSource } from '@repo/database';
import { createPaginationConfig, type ModelFieldPaths } from '@repo/database/pagination';
import { type ChangelogSnapshot, diffChangelogSnapshots, type IpamChangelogTable } from '@repo/utils';

export const changelogPaginationConfig = createPaginationConfig<ModelFieldPaths<Changelog>>({
  searchableFields: [],
  filterFields: {},
  sortableFields: { createdAt: 'createdAt' },
  defaultSort: [
    { field: 'createdAt', direction: 'desc' },
    { field: 'id', direction: 'desc' },
  ],
});

export interface ChangelogAttribution {
  organizationId: string | null;
  actorId: string | null;
  actorType: RequestSource | null;
}

export function changelogCreateData(
  tableName: IpamChangelogTable,
  pk: string,
  before: ChangelogSnapshot | null,
  after: ChangelogSnapshot | null,
  attribution: ChangelogAttribution,
): Prisma.ChangelogUncheckedCreateInput {
  return {
    tableName,
    pk,
    before: before ?? Prisma.JsonNull,
    after: after ?? Prisma.JsonNull,
    diff: diffChangelogSnapshots(before, after),
    ...attribution,
  };
}
