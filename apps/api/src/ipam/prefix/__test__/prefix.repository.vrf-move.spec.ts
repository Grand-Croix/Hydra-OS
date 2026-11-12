import { ConflictException } from '@nestjs/common';
import type { ContextService } from 'src/common/context/context.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import type { IpamQueryExecutor } from '../../shared/base-ipam.repository';
import { PrefixEntity } from '../prefix.entity';
import { PrefixRepository } from '../prefix.repository';

const ORG_ID = 'org-1';

function movedPrefix(parentId: string | null): PrefixEntity {
  const entity = PrefixEntity.restore({
    id: 'prefix-1',
    prefix: '10.20.0.0/24',
    status: 'ACTIVE',
    role: null,
    organizationId: ORG_ID,
    vrfId: 'vrf-a',
    parentId: null,
    vlanId: null,
    gatewayIpId: null,
    vrrpVipId: null,
    prefixRoleId: null,
    description: null,
    associatedPrefixId: null,
    bondParameters: null,
    zoneId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
  });
  entity.applyUpdate({ vrfId: 'vrf-b', parentId });
  return entity;
}

function makeExecutor(rows: unknown[]) {
  const queryRaw = vi.fn().mockResolvedValue(rows);
  const executor: IpamQueryExecutor = { queryRaw, executeRaw: vi.fn(), createChangelog: vi.fn() };
  return { executor, queryRaw };
}

const repo = new PrefixRepository(
  {} as unknown as PrismaClient,
  { organizationId: ORG_ID } as unknown as ContextService,
);

describe('PrefixRepository.ensureNoVrfMoveConflict', () => {
  it('rejects a move into a vrf that already holds an overlapping prefix', async () => {
    const { executor } = makeExecutor([{ id: 'other', prefix: '10.20.0.0/16' }]);

    await expect(repo.ensureNoVrfMoveConflict(movedPrefix(null), executor)).rejects.toThrow(
      new ConflictException('Prefix overlaps existing prefix 10.20.0.0/16'),
    );
  });

  it('allows a move into a vrf with no overlapping prefix', async () => {
    const { executor } = makeExecutor([]);

    await expect(repo.ensureNoVrfMoveConflict(movedPrefix(null), executor)).resolves.toBeUndefined();
  });

  it('looks for overlaps in the target vrf, excluding the prefix and its new parent chain', async () => {
    const { executor, queryRaw } = makeExecutor([]);

    await repo.ensureNoVrfMoveConflict(movedPrefix('parent-1'), executor);

    const [template, ...values] = queryRaw.mock.calls[0];
    expect(template.join('?')).toContain('NOT IN (SELECT id FROM ancestors)');
    expect(values).toEqual(['parent-1', ORG_ID, 'vrf-b', '10.20.0.0/24', 'prefix-1']);
  });
});
