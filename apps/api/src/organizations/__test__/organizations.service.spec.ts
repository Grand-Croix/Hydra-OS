import { ConflictException, ForbiddenException } from '@nestjs/common';
import { OrganizationMembershipRole, TenantType } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ContextService } from '../../common/context/context.service';
import { DeploymentProjectRecord } from '../../deployments/deployment-project.record';
import { OrganizationsService } from '../organizations.service';

const { Owner, Member } = OrganizationMembershipRole;

function build(opts: {
  callerRole?: OrganizationMembershipRole;
  allowedTypes?: TenantType[];
  membership?: unknown;
  sessionCache?: unknown;
}) {
  const repo = {
    createOrganization: vi.fn().mockResolvedValue({ id: 'org-1', name: 'Org', tenantType: TenantType.DemandCustomer }),
    updateOrganization: vi.fn().mockResolvedValue({ id: 'org-1' }),
    findOrganizationById: vi
      .fn()
      .mockResolvedValue({ id: 'org-1', name: 'Org', logo: null, email: null, country: null, metadata: null }),
    findMembership: vi.fn().mockResolvedValue(opts.membership ?? null),
    findActiveSessions: vi.fn().mockResolvedValue([]),
    setActiveOrganizationForAllSessions: vi.fn().mockResolvedValue(undefined),
  };
  const ctx = {
    role: opts.callerRole ?? Owner,
    organizationId: 'org-1',
    userId: 'u1',
    requirePermission: vi.fn((_resource: string, _action: string) => {
      if ((opts.callerRole ?? Owner) === Member) throw new ForbiddenException('missing permission');
    }),
    buildAuditPayload: vi.fn(() => ({ triggeredBy: 'u1', triggeredByEmail: 'a@example.com', organizationId: 'org-1' })),
    actorFields: vi.fn(() => ({
      actorType: 'UI',
      actorId: 'u1',
      actorLabel: 'a@example.com',
      apiKeyId: null,
      apiKeyLabel: null,
    })),
    requestFields: vi.fn(() => ({ method: 'PATCH', path: '/api/v1/organizations', ipAddress: null, userAgent: null })),
    requestId: 'req-1',
    finalizeIntents: vi.fn(),
  } as unknown as ContextService;
  const allowedOrgTypes = { getAllowedOrgTypes: () => opts.allowedTypes ?? [TenantType.DemandCustomer] };
  const logger = { warn: vi.fn(), log: vi.fn() };
  const rbacResolver = { resolveEffectivePermissions: vi.fn().mockResolvedValue(new Set<string>()) };
  const membershipsRepo = {
    create: vi.fn().mockResolvedValue({}),
    requireSystemRoleId: vi.fn().mockResolvedValue('role-owner'),
    countLiveOwnedOrganizations: vi.fn().mockResolvedValue(0),
  };
  const prisma = {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ $executeRaw: vi.fn() })),
  };
  const eventLog = { recordInTransaction: vi.fn().mockResolvedValue(undefined) };
  const service = new OrganizationsService(
    repo as never,
    membershipsRepo as never,
    { emit: vi.fn() } as never,
    ctx,
    (opts.sessionCache ?? null) as never,
    allowedOrgTypes as never,
    rbacResolver as never,
    prisma as never,
    eventLog as never,
    logger as never,
  );
  return { service, repo, logger, ctx, eventLog, membershipsRepo };
}

describe('OrganizationsService.create — server-side tenant-type enforcement', () => {
  it('rejects a tenant type not permitted on the instance (client cannot forge type)', async () => {
    const { service, repo } = build({ allowedTypes: [TenantType.DemandCustomer] });
    await expect(service.create({ name: 'Acme', type: 'SupplyCustomer' }, 'u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repo.createOrganization).not.toHaveBeenCalled();
  });
});

describe('OrganizationsService.create — duplicate name', () => {
  it('propagates the 409 and adds no membership when the name is taken', async () => {
    const { service, repo, membershipsRepo } = build({});
    repo.createOrganization.mockRejectedValue(new ConflictException('An organization with this name already exists'));

    const attempt = service.create({ name: 'Taken', type: 'DemandCustomer' }, 'u1');

    await expect(attempt).rejects.toBeInstanceOf(ConflictException);
    await expect(attempt).rejects.toThrow('An organization with this name already exists');
    expect(membershipsRepo.create).not.toHaveBeenCalled();
  });
});

describe('OrganizationsService.create — default project', () => {
  afterEach(() => vi.restoreAllMocks());

  it('mints the org default project through the shared race-safe get-or-create', async () => {
    const findOrCreateSpy = vi
      .spyOn(DeploymentProjectRecord, 'findOrCreateDefaultUnscoped')
      .mockResolvedValue({ id: 'proj-1' } as never);
    const { service } = build({});

    await service.create({ name: 'Acme', type: 'DemandCustomer' }, 'u1');

    expect(findOrCreateSpy).toHaveBeenCalledWith('org-1');
  });
});

describe('OrganizationsService.update — requirePermission gate', () => {
  it('blocks a non-privileged (Member) caller', async () => {
    const { service, repo } = build({ callerRole: Member });
    await expect(service.update({ name: 'New name' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.updateOrganization).not.toHaveBeenCalled();
  });

  it('allows a privileged (Owner) caller and writes an audit line', async () => {
    const { service, repo, ctx, logger } = build({ callerRole: Owner });
    await expect(service.update({ name: 'New name' })).resolves.toBeDefined();
    expect(repo.updateOrganization).toHaveBeenCalledWith(
      'org-1',
      {
        name: 'New name',
        logo: undefined,
        email: undefined,
        country: undefined,
        metadata: undefined,
      },
      expect.anything(),
    );
    expect(ctx.buildAuditPayload).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('actor=a@example.com'));
  });
});

describe('OrganizationsService.setActiveOrganization — cross-org membership check', () => {
  it('rejects activating an org the user is not a member of', async () => {
    const { service, repo } = build({ membership: null });
    await expect(service.setActiveOrganization('u1', 'org-2')).rejects.toBeInstanceOf(ConflictException);
    expect(repo.findMembership).toHaveBeenCalledWith('u1', 'org-2');
    expect(repo.findActiveSessions).not.toHaveBeenCalled();
    expect(repo.setActiveOrganizationForAllSessions).not.toHaveBeenCalled();
  });

  it('logs and still succeeds when a session-cache delete fails (DB is the source of truth)', async () => {
    const sessionCache = { get: vi.fn(), set: vi.fn(), delete: vi.fn().mockRejectedValue(new Error('redis down')) };
    const { service, repo, logger } = build({ membership: { role: Owner }, sessionCache });
    repo.findActiveSessions.mockResolvedValue([{ token: 'tok-1' }]);

    await expect(service.setActiveOrganization('u1', 'org-1')).resolves.toEqual({
      success: true,
      organizationId: 'org-1',
    });
    expect(sessionCache.delete).toHaveBeenCalledWith('tok-1');
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});
