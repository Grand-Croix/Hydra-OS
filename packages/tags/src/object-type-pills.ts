import { TagObjectType } from '@repo/database';
import { queryPillValues } from '@repo/database/pagination';
import type { TagAssignmentRepository } from './tag-assignment.repository';
import { visibleObjectIds } from './taggable-kinds';

const OBJECT_TYPES = Object.values(TagObjectType);

/**
 * Ids of the tags on objects the scope can see, for the object types the `objectType` pills keep
 * (the legacy `objectType` param narrows them further); undefined when neither filters by type.
 */
export async function tagIdsForObjectTypes(
  assignments: TagAssignmentRepository,
  organizationId: string | null,
  query: { objectType?: TagObjectType; filters?: string },
): Promise<string[] | undefined> {
  const pillTypes = queryPillValues(query.filters, 'objectType', OBJECT_TYPES);
  const types = query.objectType
    ? (pillTypes ?? [query.objectType]).filter((type) => type === query.objectType)
    : pillTypes;
  if (!types) return undefined;
  return assignments.tagIdsUsedOn(types, visibleObjectIds(organizationId));
}
