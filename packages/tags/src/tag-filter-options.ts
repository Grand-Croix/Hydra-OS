import type { TagObjectType } from '@repo/database';
import type { TagAssignmentRepository } from './tag-assignment.repository';
import type { TagRepository, TagSummaryRow } from './tag.repository';
import { visibleAssignments } from './taggable-kinds';

type TagFilterOptionRow = TagSummaryRow & { count: number };

/** Every tag on a visible object of `objectType` with that count, unpaginated; a null org reads across tenants. */
export async function tagFilterOptions(
  assignments: TagAssignmentRepository,
  repo: TagRepository,
  objectType: TagObjectType,
  organizationId: string | null,
): Promise<TagFilterOptionRow[]> {
  const counts = await assignments.countByTagOn(objectType, visibleAssignments(organizationId, objectType));
  const tags = await repo.listSummariesByIds([...counts.keys()], organizationId);
  return tags.map((tag) => ({ ...tag, count: counts.get(tag.id) ?? 0 }));
}
