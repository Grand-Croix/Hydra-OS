import { describe, expect, it, vi } from 'vitest';
import { TagAssignmentRepository, type TagAssignmentPrisma } from '../tag-assignment.repository';
import { tagFilterOptions } from '../tag-filter-options';
import { TagRepository, type TagPrisma } from '../tag.repository';

function build(counts: Array<{ tagId: string; count: number }>, tags: Array<Record<string, unknown>>) {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue(counts),
    tag: { findMany: vi.fn().mockResolvedValue(tags) },
  };
  return {
    prisma,
    assignments: new TagAssignmentRepository(prisma as unknown as TagAssignmentPrisma),
    repo: new TagRepository(prisma as unknown as TagPrisma),
  };
}

describe('tagFilterOptions', () => {
  it('returns every tag used on the type with its count, in two queries and without a page cap', async () => {
    const counts = Array.from({ length: 150 }, (_, i) => ({ tagId: `tag-${i}`, count: i + 1 }));
    const tags = counts.map(({ tagId }) => ({
      id: tagId,
      name: tagId,
      slug: tagId,
      color: null,
      organizationId: 'org-1',
    }));
    const { prisma, assignments, repo } = build(counts, tags);

    const options = await tagFilterOptions(assignments, repo, 'INTERFACE', 'org-1');

    expect(options).toHaveLength(150);
    expect(options[149]).toEqual({
      id: 'tag-149',
      name: 'tag-149',
      slug: 'tag-149',
      color: null,
      organizationId: 'org-1',
      count: 150,
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.tag.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.tag.findMany.mock.calls[0][0].where.id.in).toHaveLength(150);
  });

  it('skips the tag query when no visible object of the type carries a tag', async () => {
    const { prisma, assignments, repo } = build([], []);

    await expect(tagFilterOptions(assignments, repo, 'INTERFACE', null)).resolves.toEqual([]);
    expect(prisma.tag.findMany).not.toHaveBeenCalled();
  });
});
