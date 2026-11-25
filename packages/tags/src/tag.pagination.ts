import { type Tag, TagObjectType } from '@repo/database';
import { createPaginationConfig, enumPill, type ModelFieldPaths } from '@repo/database/pagination';

type TagField = ModelFieldPaths<Tag>;

export const OBJECT_TYPE_PILL = enumPill('objectType', Object.values(TagObjectType));

export const tagsPaginationConfig = createPaginationConfig<TagField>({
  searchableFields: ['name', 'slug', 'description'],
  filterFields: {},
  sortableFields: {
    name: 'name',
    slug: 'slug',
    createdAt: 'createdAt',
  },
  defaultSort: [{ field: 'name', direction: 'asc' }],
  advancedFilterFields: {
    organization: { prismaField: 'organization.name', type: 'string', optionalRelation: true },
  },
  callerFilterFields: OBJECT_TYPE_PILL.fields,
});
