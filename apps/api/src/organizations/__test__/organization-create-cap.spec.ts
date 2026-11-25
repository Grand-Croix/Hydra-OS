// Proves one user cannot own more than MAX_OWNED_ORGANIZATIONS live organizations through POST /organizations.
// Service cases mock the repositories; the count cases check the query that decides which memberships count.
import { ConflictException } from '@nestjs/common';
import { OrganizationMembershipRole, TenantType } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeploymentProjectRecord } from '../../deployments/deployment-project.record';
import { OrganizationMembershipsRepository } from '../members/organization-members.repository';
import { MAX_OWNED_ORGANIZATIONS, OrganizationsService } from '../organizations.service';

function build(owned: number) {
  const tx = { $executeRaw: vi.fn().mockResolvedValue(0) };
  const repo = {
    createOrganization: vi
      .fn()
      .mockResolvedValue({ id: 'org-new', name: 'Acme', tenantType: TenantType.DemandCustomer }),
  };
  const membershipsRepo = {
    requireSystemRoleId: vi.fn().mockResolvedValue('role-owner'),
    countLiveOwnedOrganizations: vi.fn().mockResolvedValue(owned),
    create: vi.fn().mockResolvedValue({}),
  };
  const prisma = { $transaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)) };
  const service = new OrganizationsService(
    repo as never,
    membershipsRepo as never,
    { emit: vi.fn() } as never,
    {} as never,
    null as never,
    { getAllowedOrgTypes: () => [TenantType.DemandCustomer] } as never,
    {} as never,
    {} as never,
    prisma as never,
    {} as never,
    { log: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, repo, membershipsRepo, tx };
}

describe('OrganizationsService.create — owned-organization cap', () => {
  afterEach(() => vi.restoreAllMocks());

  it('creates the organization and its Owner membership in one transaction when the user owns one fewer than the cap', async () => {
    vi.spyOn(DeploymentProjectRecord, 'findOrCreateDefaultUnscoped').mockResolvedValue({ id: 'proj-1' } as never);
    const { service, repo, membershipsRepo, tx } = build(MAX_OWNED_ORGANIZATIONS - 1);

    await expect(service.create({ name: 'Acme', type: 'DemandCustomer' }, 'u1')).resolves.toMatchObject({
      id: 'org-new',
    });

    expect(membershipsRepo.countLiveOwnedOrganizations).toHaveBeenCalledWith('u1', 'role-owner', tx);
    expect(repo.createOrganization).toHaveBeenCalledWith({ name: 'Acme', tenantType: TenantType.DemandCustomer }, tx);
    expect(membershipsRepo.create).toHaveBeenCalledWith(
      'org-new',
      'u1',
      OrganizationMembershipRole.Owner,
      'role-owner',
      tx,
    );
  });

  it('refuses with 409 at the cap without creating an organization or membership', async () => {
    const { service, repo, membershipsRepo } = build(MAX_OWNED_ORGANIZATIONS);

    const attempt = service.create({ name: 'Acme', type: 'DemandCustomer' }, 'u1');

    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    await expect(attempt).rejects.toThrow('Organization limit reached (10). Contact support to raise it.');
    expect(repo.createOrganization).not.toHaveBeenCalled();
    expect(membershipsRepo.create).not.toHaveBeenCalled();
  });

  it('takes the per-user lock before counting', async () => {
    const { service, membershipsRepo, tx } = build(MAX_OWNED_ORGANIZATIONS);

    await expect(service.create({ name: 'Acme', type: 'DemandCustomer' }, 'u1')).rejects.toBeInstanceOf(
      ConflictException,
    );

    const [lockSql, lockKey] = tx.$executeRaw.mock.calls[0]!;
    expect(lockSql.join('?')).toContain('pg_advisory_xact_lock(hashtext(');
    expect(lockKey).toBe('org_create:u1');
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      membershipsRepo.countLiveOwnedOrganizations.mock.invocationCallOrder[0]!,
    );
  });
});

describe('OrganizationMembershipsRepository.countLiveOwnedOrganizations', () => {
  function countWhere() {
    const count = vi.fn().mockResolvedValue(0);
    const repo = new OrganizationMembershipsRepository({ member: { count } } as never);
    return { repo, count };
  }

  it('does not count memberships held under a non-Owner role', async () => {
    const { repo, count } = countWhere();

    await repo.countLiveOwnedOrganizations('u1', 'role-owner');

    expect(count.mock.calls[0]![0].where).toMatchObject({ userId: 'u1', assignedRoleId: 'role-owner' });
  });

  it('does not count deleted organizations or removed memberships', async () => {
    const { repo, count } = countWhere();

    await repo.countLiveOwnedOrganizations('u1', 'role-owner');

    expect(count.mock.calls[0]![0].where).toMatchObject({ deletedAt: null, organization: { deletedAt: null } });
  });
});
