import type { TagObjectType } from '@repo/database';
import type { TagAssignmentRepository } from './tag-assignment.repository';
import { assignableScope, type TagRepository, type TagSummaryRow } from './tag.repository';

export interface ObjectTags {
  assigned: TagSummaryRow[];
  available: TagSummaryRow[];
}

/** One object's current tags plus every tag `organizationId` may assign (its own and global ones); both scoped alike. */
export async function objectTags(
  assignments: TagAssignmentRepository,
  repo: TagRepository,
  objectType: TagObjectType,
  objectId: string,
  organizationId: string | null,
): Promise<ObjectTags> {
  const [byObject, available] = await Promise.all([
    assignments.tagsByObject(objectType, [objectId], assignableScope(organizationId)),
    repo.listVisibleTo(organizationId),
  ]);
  return { assigned: byObject.get(objectId) ?? [], available };
}
