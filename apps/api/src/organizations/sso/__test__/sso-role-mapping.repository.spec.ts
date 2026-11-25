import { describe, expect, it, vi } from 'vitest';

import { SsoRoleMappingsRepository } from '../sso-role-mapping.repository';

const PROVIDER_ID = 'org-1-provider';
const MAPPINGS = [{ externalValue: 'support', internalRoleId: 'role-support' }];
const FORWARDING_CONFIG = JSON.stringify({ clientId: 'client-1', mapping: { extraFields: { roles: 'roles' } } });

function build(provider: Record<string, unknown> | null) {
  const prisma = {
    ssoProvider: { findUnique: vi.fn().mockResolvedValue(provider) },
    ssoRoleMapping: { findMany: vi.fn().mockResolvedValue(MAPPINGS) },
  };
  const repository = new SsoRoleMappingsRepository(prisma as never);
  return { prisma, repository };
}

const providerRow = (overrides: Record<string, unknown> = {}) => ({
  rolesClaimName: 'roles',
  demoteOnMissingClaim: true,
  defaultRoleId: 'role-basic',
  oidcConfig: FORWARDING_CONFIG,
  ...overrides,
});

describe('SsoRoleMappingsRepository.findRoleSyncConfig', () => {
  it('reads the claim name, the demotion option, the default role and the stored config by provider id', async () => {
    const { prisma, repository } = build(providerRow());

    await repository.findRoleSyncConfig(PROVIDER_ID);

    expect(prisma.ssoProvider.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { providerId: PROVIDER_ID },
      select: { rolesClaimName: true, demoteOnMissingClaim: true, defaultRoleId: true, oidcConfig: true },
    });
  });

  it('returns the demotion rule when the option is on and the stored config forwards the claim', async () => {
    const { repository } = build(providerRow());

    await expect(repository.findRoleSyncConfig(PROVIDER_ID)).resolves.toEqual({
      claimName: 'roles',
      mappings: MAPPINGS,
      demotion: { defaultRoleId: 'role-basic', claimForwarded: true },
    });
  });

  it('returns no demotion rule when the option is off', async () => {
    const { repository } = build(providerRow({ demoteOnMissingClaim: false }));

    await expect(repository.findRoleSyncConfig(PROVIDER_ID)).resolves.toMatchObject({ demotion: null });
  });

  it('returns no demotion rule and reads no mapping when the provider has no claim name', async () => {
    const { prisma, repository } = build(providerRow({ rolesClaimName: null }));

    await expect(repository.findRoleSyncConfig(PROVIDER_ID)).resolves.toEqual({
      claimName: null,
      mappings: [],
      demotion: null,
    });
    expect(prisma.ssoRoleMapping.findMany).not.toHaveBeenCalled();
  });

  it('marks the claim as not forwarded when the stored config does not list it', async () => {
    const { repository } = build(providerRow({ oidcConfig: JSON.stringify({ clientId: 'client-1' }) }));

    await expect(repository.findRoleSyncConfig(PROVIDER_ID)).resolves.toMatchObject({
      demotion: { defaultRoleId: 'role-basic', claimForwarded: false },
    });
  });

  it('returns null for an unknown provider', async () => {
    const { repository } = build(null);

    await expect(repository.findRoleSyncConfig(PROVIDER_ID)).resolves.toBeNull();
  });
});
