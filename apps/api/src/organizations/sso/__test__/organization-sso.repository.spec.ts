import { describe, expect, it, vi } from 'vitest';

import { OrganizationSsoRepository } from '../organization-sso.repository';

const PROVIDER_ID = 'org-1-provider';

function build() {
  const prisma = {
    ssoProvider: {
      update: vi.fn().mockReturnValue('update-op'),
      updateMany: vi.fn().mockReturnValueOnce('displace-op').mockReturnValueOnce('verify-op'),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockReturnValue('delete-op'),
    },
    account: {
      deleteMany: vi.fn().mockReturnValue('purge-op'),
    },
    $transaction: vi.fn().mockResolvedValue(['first', 'second']),
  };
  const repository = new OrganizationSsoRepository(prisma as never);
  return { prisma, repository };
}

describe('updateAndUnlinkAccounts', () => {
  it('runs the provider update and the account purge in one transaction and returns the row', async () => {
    const { prisma, repository } = build();
    const result = await repository.updateAndUnlinkAccounts(PROVIDER_ID, { issuer: 'https://new-idp.example.com' });
    expect(prisma.$transaction).toHaveBeenCalledWith(['update-op', 'purge-op']);
    expect(prisma.ssoProvider.update).toHaveBeenCalledWith({
      where: { providerId: PROVIDER_ID },
      data: { issuer: 'https://new-idp.example.com' },
    });
    expect(prisma.account.deleteMany).toHaveBeenCalledWith({ where: { providerId: PROVIDER_ID } });
    expect(result).toBe('first');
  });
});

describe('deleteWithLinkedAccounts', () => {
  it('purges linked accounts and deletes the provider in one transaction', async () => {
    const { prisma, repository } = build();
    await repository.deleteWithLinkedAccounts(PROVIDER_ID);
    expect(prisma.$transaction).toHaveBeenCalledWith(['purge-op', 'delete-op']);
    expect(prisma.account.deleteMany).toHaveBeenCalledWith({ where: { providerId: PROVIDER_ID } });
    expect(prisma.ssoProvider.delete).toHaveBeenCalledWith({ where: { providerId: PROVIDER_ID } });
  });
});

describe('markDomainVerified', () => {
  it('displaces every other claim on the exact domain and verifies this one via compare-and-swap in one transaction', async () => {
    const { prisma, repository } = build();
    const at = new Date('2026-03-01');
    prisma.$transaction.mockResolvedValueOnce([{ count: 2 }, { count: 1 }]);
    const result = await repository.markDomainVerified(PROVIDER_ID, 'acme.com', 'tok-1', at);
    expect(prisma.$transaction).toHaveBeenCalledWith(['displace-op', 'verify-op']);
    expect(prisma.ssoProvider.updateMany).toHaveBeenNthCalledWith(1, {
      where: { domain: 'acme.com', providerId: { not: PROVIDER_ID } },
      data: { domainVerifiedAt: null, domainSupersededAt: at, enabled: false, required: false },
    });
    expect(prisma.ssoProvider.updateMany).toHaveBeenNthCalledWith(2, {
      where: { providerId: PROVIDER_ID, domain: 'acme.com', domainVerificationToken: 'tok-1', domainVerifiedAt: null },
      data: { domainVerifiedAt: at, domainSupersededAt: null },
    });
    expect(result).toBe(1);
  });

  it('is a no-op that reports zero when the provider changed or was deleted between read and write', async () => {
    const { prisma, repository } = build();
    const at = new Date('2026-03-01');
    prisma.$transaction.mockResolvedValueOnce([{ count: 0 }, { count: 0 }]);
    const result = await repository.markDomainVerified(PROVIDER_ID, 'acme.com', 'tok-1', at);
    expect(result).toBe(0);
  });
});

describe('findAllVerified', () => {
  it('reads only rows with a verified domain', async () => {
    const { prisma, repository } = build();
    await repository.findAllVerified();
    expect(prisma.ssoProvider.findMany).toHaveBeenCalledWith({ where: { domainVerifiedAt: { not: null } } });
  });
});

describe('findLockGateInfo', () => {
  it('returns null when no provider is configured for the organization', async () => {
    const { repository } = build();
    const result = await repository.findLockGateInfo('org-1');
    expect(result).toBeNull();
  });

  it('projects domain, enabled, claim name, and the role-mapping count in one query', async () => {
    const { prisma, repository } = build();
    prisma.ssoProvider.findFirst.mockResolvedValue({
      domain: 'acme.com',
      enabled: true,
      rolesClaimName: 'roles',
      _count: { roleMappings: 3 },
    });

    const result = await repository.findLockGateInfo('org-1');

    expect(prisma.ssoProvider.findFirst).toHaveBeenCalledWith({
      where: { organizationId: 'org-1' },
      select: {
        domain: true,
        enabled: true,
        rolesClaimName: true,
        _count: { select: { roleMappings: true } },
      },
    });
    expect(result).toEqual({
      domain: 'acme.com',
      enabled: true,
      rolesClaimName: 'roles',
      roleMappingCount: 3,
    });
  });
});

describe('recordRoleSyncDiagnostic', () => {
  it('writes the most-recent-success snapshot fields', async () => {
    const { prisma, repository } = build();
    const verifiedAt = new Date('2026-03-01');

    await repository.recordRoleSyncDiagnostic(PROVIDER_ID, {
      claimValue: 'Admin',
      resolvedRoleId: 'role-admin',
      verifiedAt,
    });

    expect(prisma.ssoProvider.update).toHaveBeenCalledWith({
      where: { providerId: PROVIDER_ID },
      data: {
        lastRoleSyncVerifiedAt: verifiedAt,
        lastRoleSyncClaimValue: 'Admin',
        lastRoleSyncResolvedRoleId: 'role-admin',
      },
    });
  });
});
