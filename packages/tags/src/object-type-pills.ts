import type { TagObjectType } from '@repo/database';
import type { TagAssignmentRepository } from './tag-assignment.repository';
import { OBJECT_TYPE_PILL } from './tag.pagination';
import { visibleObjectIds } from './taggable-kinds';

/**
 * Ids of the tags on objects the scope can see, for the object types the `objectType` pills keep
 * (the legacy `objectType` param narrows them further); undefined when neither filters by type.
 */
export async function tagIdsForObjectTypes(
  assignments: TagAssignmentRepository,
  organizationId: string | null,
  query: { objectType?: TagObjectType; filters?: string },
): Promise<string[] | undefined> {
  const pillTypes = OBJECT_TYPE_PILL.values(query.filters);
  const types = query.objectType
    ? (pillTypes ?? [query.objectType]).filter((type) => type === query.objectType)
    : pillTypes;
  if (!types) return undefined;
  return assignments.tagIdsUsedOn(types, visibleObjectIds(organizationId));
}
