import { BadRequestException } from '@nestjs/common';
import { Prisma, TagObjectType } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyObjectTagDelta, assertTagsAssignable } from '../object-tag-delta';

describe('applyObjectTagDelta', () => {
  const tx = { tagAssignment: { createMany: vi.fn(), deleteMany: vi.fn() } };
  const run = (delta: Parameters<typeof applyObjectTagDelta>[3]) =>
    applyObjectTagDelta(tx as never, TagObjectType.INTERFACE, 'iface-1', delta);

  beforeEach(() => {
    vi.resetAllMocks();
    tx.tagAssignment.createMany.mockResolvedValue({ count: 1 });
    tx.tagAssignment.deleteMany.mockResolvedValue({ count: 1 });
  });

  it('removes and adds only the named tags and returns the rows changed', async () => {
    tx.tagAssignment.createMany.mockResolvedValue({ count: 0 });

    await expect(run({ addTagIds: ['t1', 't1'], removeTagIds: ['t2'] })).resolves.toEqual({ added: 0, removed: 1 });
    expect(tx.tagAssignment.deleteMany).toHaveBeenCalledWith({
      where: { objectType: 'INTERFACE', objectId: 'iface-1', tagId: { in: ['t2'] } },
    });
    expect(tx.tagAssignment.createMany).toHaveBeenCalledWith({
      data: [{ tagId: 't1', objectType: 'INTERFACE', objectId: 'iface-1' }],
      skipDuplicates: true,
    });
  });

  it('issues no write for an empty delta', async () => {
    await expect(run({ addTagIds: [], removeTagIds: [] })).resolves.toEqual({ added: 0, removed: 0 });
    expect(tx.tagAssignment.createMany).not.toHaveBeenCalled();
    expect(tx.tagAssignment.deleteMany).not.toHaveBeenCalled();
  });

  it('maps a tag deleted before the insert to a 400', async () => {
    tx.tagAssignment.createMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('fk', { code: 'P2003', clientVersion: 'test' }),
    );

    const write = run({ addTagIds: ['t1'] });

    await expect(write).rejects.toBeInstanceOf(BadRequestException);
    await expect(write).rejects.toThrow('A tag was deleted while saving; reload and retry');
  });

  it('rethrows other errors untouched', async () => {
    const failure = new Error('connection reset');
    tx.tagAssignment.deleteMany.mockRejectedValue(failure);

    await expect(run({ removeTagIds: ['t1'] })).rejects.toBe(failure);
  });
});

describe('assertTagsAssignable', () => {
  const repo = { findVisibleIds: vi.fn() };

  beforeEach(() => repo.findVisibleIds.mockReset());

  it('names each id outside the scope once, worded for the owner', async () => {
    repo.findVisibleIds.mockResolvedValue(['t1']);

    await expect(assertTagsAssignable(repo, ['t1', 't2', 't2'], 'org-1', 'device')).rejects.toThrow(
      "Tags must be global or owned by the device's organization: t2",
    );
    expect(repo.findVisibleIds).toHaveBeenCalledWith(['t1', 't2', 't2'], 'org-1');
  });

  it('skips the lookup for no ids', async () => {
    await expect(assertTagsAssignable(repo, [], null, 'object')).resolves.toBeUndefined();
    expect(repo.findVisibleIds).not.toHaveBeenCalled();
  });
});
