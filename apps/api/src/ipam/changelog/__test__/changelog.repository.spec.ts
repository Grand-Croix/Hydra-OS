import { Prisma, RequestSource } from '@repo/database';
import type { IpamChangelogTable } from '@repo/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseIpamRepository } from '../../shared/base-ipam.repository';
import { IpamChangelogRepository } from '../changelog.repository';

class TestAuditRepository extends BaseIpamRepository {
  audit(
    tableName: IpamChangelogTable,
    pk: string,
    before: Prisma.InputJsonObject | null,
    after: Prisma.InputJsonObject | null,
  ) {
    return this.writeAudit(tableName, pk, before, after);
  }
}

const ORG = 'caller-org';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c-1',
    tableName: 'Prefix',
    pk: 'pfx-1',
    before: { id: 'pfx-1', description: 'old', deletedAt: null, updatedAt: '2026-01-01T00:00:00.000Z' },
    after: { id: 'pfx-1', description: 'new', deletedAt: null, updatedAt: '2026-01-02T00:00:00.000Z' },
    diff: {
      description: { before: 'old', after: 'new' },
      updatedAt: { before: '2026-01-01T00:00:00.000Z', after: '2026-01-02T00:00:00.000Z' },
    },
    organizationId: ORG,
    actorId: 'user-1',
    actorType: RequestSource.UI,
    createdAt: new Date('2026-01-02T00:00:00Z'),
    ...overrides,
  };
}

describe('IpamChangelogRepository (read path)', () => {
  let mockPrisma: {
    changelog: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
    user: { findMany: ReturnType<typeof vi.fn> };
  };
  let repo: IpamChangelogRepository;

  beforeEach(() => {
    mockPrisma = {
      changelog: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      user: { findMany: vi.fn().mockResolvedValue([]) },
    };
    repo = new IpamChangelogRepository(mockPrisma as any);
  });

  it('scopes to the caller org plus unowned rows of the global catalogs, newest first', async () => {
    await repo.listIpamChangelog({ page: 1 }, ORG);

    expect(mockPrisma.changelog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tableName: { in: expect.arrayContaining(['Prefix', 'Asn', 'Gateway', 'IpamPrefixVlanRole', 'VlanGroup']) },
          OR: [
            { organizationId: ORG },
            { organizationId: null, tableName: { in: ['IpamPrefixVlanRole', 'VlanGroup'] } },
          ],
        }),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });

  it('narrows to one record and pages', async () => {
    await repo.listIpamChangelog({ page: 2, pageSize: 10, tableName: 'Vrf', pk: 'vrf-1' }, ORG);

    expect(mockPrisma.changelog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tableName: 'Vrf', pk: 'vrf-1' }),
        skip: 10,
        take: 10,
      }),
    );
  });

  it('nests the actor, derives the action and leaves updatedAt out of the changes', async () => {
    mockPrisma.changelog.findMany.mockResolvedValue([row()]);
    mockPrisma.changelog.count.mockResolvedValue(1);
    mockPrisma.user.findMany.mockResolvedValue([{ id: 'user-1', name: '', email: 'ops@example.com' }]);

    const page = await repo.listIpamChangelog({ page: 1 }, ORG);

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['user-1'] } },
      select: { id: true, name: true, email: true },
    });
    expect(page.meta.totalItems).toBe(1);
    expect(page.data).toEqual([
      expect.objectContaining({
        id: 'c-1',
        tableName: 'Prefix',
        action: 'update',
        actor: { id: 'user-1', name: 'ops@example.com' },
        actorType: RequestSource.UI,
        changes: { description: { before: 'old', after: 'new' } },
      }),
    ]);
  });

  it('reads creates, archives and actorless rows', async () => {
    mockPrisma.changelog.findMany.mockResolvedValue([
      row({ id: 'c-create', before: null, actorId: null, actorType: RequestSource.SYSTEM }),
      row({ id: 'c-trigger-create', before: {} }),
      row({ id: 'c-archive', after: { id: 'pfx-1', deletedAt: '2026-01-03T00:00:00.000Z' } }),
      row({ id: 'c-other-table', tableName: 'Device' }),
    ]);
    mockPrisma.user.findMany.mockResolvedValue([{ id: 'user-1', name: 'Ops', email: 'ops@example.com' }]);

    const page = await repo.listIpamChangelog({ page: 1 }, ORG);

    expect(page.data.map(({ id, action, actor, before }) => ({ id, action, actor, before }))).toEqual([
      { id: 'c-create', action: 'create', actor: null, before: null },
      { id: 'c-trigger-create', action: 'create', actor: { id: 'user-1', name: 'Ops' }, before: null },
      { id: 'c-archive', action: 'delete', actor: { id: 'user-1', name: 'Ops' }, before: expect.any(Object) },
    ]);
  });
});

describe('writeAudit (write path attribution)', () => {
  let mockPrisma: { changelog: { create: ReturnType<typeof vi.fn> } };

  function build(resolveActor: () => unknown, identity: unknown) {
    mockPrisma = { changelog: { create: vi.fn().mockResolvedValue({}) } };
    const ctx = { resolveActor, identity } as any;
    return new TestAuditRepository(mockPrisma as any, ctx);
  }

  it('populates organizationId + actor from request context', async () => {
    const repo = build(() => ({ actorId: 'user-1', actorType: RequestSource.UI }), { organizationId: 'caller-org' });

    await repo.audit('Vrf', 'vrf-1', null, { id: 'vrf-1' });

    expect(mockPrisma.changelog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tableName: 'Vrf',
        pk: 'vrf-1',
        organizationId: 'caller-org',
        actorId: 'user-1',
        actorType: RequestSource.UI,
      }),
    });
  });

  it('leaves actor null when no principal is in scope', async () => {
    const repo = build(() => ({ actorId: null, actorType: null }), undefined);

    await repo.audit('Vrf', 'vrf-1', null, { id: 'vrf-1' });

    expect(mockPrisma.changelog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ organizationId: null, actorId: null, actorType: null }),
    });
  });
});
