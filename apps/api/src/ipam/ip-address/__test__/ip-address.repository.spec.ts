import { BadRequestException } from '@nestjs/common';
import type { ContextService } from 'src/common/context/context.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import { IpAddressRepository } from '../ip-address.repository';

function buildRepository(overrides: { inside?: unknown }) {
  const prisma = { ipAddress: { findUnique: vi.fn().mockResolvedValue(overrides.inside ?? null) } };
  const contextService = { organizationId: 'org-1' } as unknown as ContextService;
  return { prisma, repository: new IpAddressRepository(prisma as unknown as PrismaClient, contextService) };
}

describe('IpAddressRepository.assertNatInsideValid', () => {
  it('rejects an address as its own nat inside address', async () => {
    const { repository } = buildRepository({});

    await expect(repository.assertNatInsideValid('ip-1', 'ip-1')).rejects.toThrow(BadRequestException);
  });

  it('rejects a nat inside address outside the organization', async () => {
    const { repository, prisma } = buildRepository({});

    await expect(repository.assertNatInsideValid('ip-1', 'ip-2')).rejects.toThrow(BadRequestException);
    expect(prisma.ipAddress.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'ip-2', organizationId: 'org-1', deletedAt: null } }),
    );
  });

  it('accepts a live nat inside address of the organization', async () => {
    const { repository } = buildRepository({ inside: { id: 'ip-2' } });

    await expect(repository.assertNatInsideValid(null, 'ip-2')).resolves.toBeUndefined();
  });
});
