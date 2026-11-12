import { BadRequestException } from '@nestjs/common';
import { Prisma, type TagObjectType } from '@repo/database';
import type { TagRepository } from './tag.repository';

export interface ObjectTagDelta {
  addTagIds?: string[];
  removeTagIds?: string[];
}

export function objectTagDeltaIds({ addTagIds = [], removeTagIds = [] }: ObjectTagDelta): string[] {
  return [...addTagIds, ...removeTagIds];
}

export function hasObjectTagDelta(delta: ObjectTagDelta): boolean {
  return objectTagDeltaIds(delta).length > 0;
}

/** The object-tags ownership rule: every id must be global or owned by `organizationId`, else 400 naming the rest. */
export async function assertTagsAssignable(
  repo: Pick<TagRepository, 'findVisibleIds'>,
  tagIds: string[],
  organizationId: string | null,
  owner: 'object' | 'device',
): Promise<void> {
  if (tagIds.length === 0) return;
  const assignable = new Set(await repo.findVisibleIds(tagIds, organizationId));
  const missing = [...new Set(tagIds)].filter((tagId) => !assignable.has(tagId));
  if (missing.length > 0) {
    throw new BadRequestException(`Tags must be global or owned by the ${owner}'s organization: ${missing.join(', ')}`);
  }
}

/** Removes then adds inside the caller's transaction, so the lists must be disjoint; tags the delta does not name stay. */
export async function applyObjectTagDelta(
  tx: Pick<Prisma.TransactionClient, 'tagAssignment'>,
  objectType: TagObjectType,
  objectId: string,
  { addTagIds = [], removeTagIds = [] }: ObjectTagDelta,
): Promise<{ added: number; removed: number }> {
  try {
    const removed =
      removeTagIds.length > 0
        ? (await tx.tagAssignment.deleteMany({ where: { objectType, objectId, tagId: { in: removeTagIds } } })).count
        : 0;
    const added =
      addTagIds.length > 0
        ? (
            await tx.tagAssignment.createMany({
              data: [...new Set(addTagIds)].map((tagId) => ({ tagId, objectType, objectId })),
              skipDuplicates: true,
            })
          ).count
        : 0;
    return { added, removed };
  } catch (error) {
    // The caller checked tag visibility before its transaction; a tag deleted in between fails the FK.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      throw new BadRequestException('A tag was deleted while saving; reload and retry');
    }
    throw error;
  }
}
