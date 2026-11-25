import { organizationSsoProviderId } from '@hydrahost/plugin-sdk';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { type PermissionDefinition, RbacResolverService } from '@repo/auth/rbac';
import { OrganizationMembershipRole, TenantType } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ssoStaffRuleFor } from '../../common/authz/__test__/staff-rule-test-helpers';
import { OperatorAudienceService, type SessionFacts } from '../../common/authz/operator-audience';
import { DesignationOperatorPolicy } from '../../common/authz/operator-policy';
import { NoStaffPolicy, type StaffCandidate } from '../../common/authz/staff-policy';
import type { ContextService } from '../../common/context/context.service';
import { DeploymentProjectRecord } from '../../deployments/deployment-project.record';
import { OrganizationsService } from '../organizations.service';

const { Owner, Member } = OrganizationMembershipRole;

function build(opts: {
  callerRole?: OrganizationMembershipRole;
  allowedTypes?: TenantType[];
  membership?: unknown;
  sessionCache?: unknown;
  memberships?: unknown[];
  rbacResolver?: Pick<RbacResolverService, 'resolveEffectivePermissions'>;
  operatorAudience?: Pick<OperatorAudienceService, 'isOperatorAudience'>;
  sessionOnlyFacts?: SessionFacts;
  onStaffHost?: boolean;
}) {
  const repo = {
    listMembershipsForUser: vi.fn().mockResolvedValue(opts.memberships ?? []),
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
    sessionOnlyFacts: opts.sessionOnlyFacts,
    onStaffHost: opts.onStaffHost ?? false,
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
  const rbacResolver = opts.rbacResolver ?? {
    resolveEffectivePermissions: vi.fn().mockResolvedValue(new Set<string>()),
  };
  const operatorAudience =
    opts.operatorAudience ?? new OperatorAudienceService(new DesignationOperatorPolicy(), new NoStaffPolicy());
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
    operatorAudience,
    prisma as never,
    eventLog as never,
    logger as never,
  );
  return { service, repo, logger, ctx, eventLog, membershipsRepo };
}

describe('OrganizationsService.listForUser — permission audience of each membership', () => {
  const SCOPE_CATALOG: PermissionDefinition[] = [
    { resource: 'device', action: 'read', description: '', audit: 'read-only' },
    { resource: 'member', action: 'read', description: '', audit: 'read-only' },
    { resource: 'scope-probe', action: 'read', description: '', audit: 'read-only', scope: 'operator' },
  ];
  const ROLE_ROWS: Record<string, string[]> = {
    'role-owner': ['device:read', 'member:read'],
    'role-reader': ['device:read'],
    'role-probe': ['device:read', 'scope-probe:read'],
  };
  const SESSION_START = new Date('2026-11-01T00:00:00Z');

  function resolver() {
    const prisma = {
      rolePermission: {
        findMany: vi.fn(async ({ where }: { where: { roleId: string } }) =>
          (ROLE_ROWS[where.roleId] ?? []).map((key) => {
            const [resource, action] = key.split(':');
            return { permission: { resource, action } };
          }),
        ),
      },
    };
    return new RbacResolverService(prisma as never, { permissions: SCOPE_CATALOG, systemRoles: [] });
  }

  function membership(organizationId: string, isInstanceOperator: boolean, assignedRoleId: string) {
    return {
      organization: { id: organizationId, name: organizationId, tenantType: TenantType.DemandCustomer, logo: null, isInstanceOperator },
      assignedRoleId,
      assignedRole: { id: assignedRoleId, name: assignedRoleId, slug: assignedRoleId, rolePermissions: [] },
      isDefaultOrg: false,
    };
  }

  async function permissionsByOrganization(opts: Parameters<typeof build>[0]) {
    const { service } = build({
      rbacResolver: resolver(),
      sessionOnlyFacts: { sessionProviderId: null, sessionCreatedAt: SESSION_START },
      ...opts,
    });
    const page = await service.listForUser('u1', { page: 1, limit: 50 });
    return Object.fromEntries(page.data.map((organization) => [organization.id, [...organization.permissions].sort()]));
  }

  it('returns the operator-scope key for an owner-capable membership of the operator organization only', async () => {
    const permissions = await permissionsByOrganization({
      memberships: [membership('org-operator', true, 'role-owner'), membership('org-tenant', false, 'role-owner')],
    });

    expect(permissions).toEqual({
      'org-operator': ['device:read', 'member:read', 'scope-probe:read'],
      'org-tenant': ['device:read', 'member:read'],
    });
  });

  it('adds no operator-scope key to an operator organization membership whose role is not owner-capable', async () => {
    const permissions = await permissionsByOrganization({
      memberships: [membership('org-operator', true, 'role-reader')],
    });

    expect(permissions).toEqual({ 'org-operator': ['device:read'] });
  });

  it('returns an operator-scope key that a role holds as a row in the operator organization only', async () => {
    const permissions = await permissionsByOrganization({
      memberships: [membership('org-operator', true, 'role-probe'), membership('org-tenant', false, 'role-probe')],
    });

    expect(permissions).toEqual({
      'org-operator': ['device:read', 'scope-probe:read'],
      'org-tenant': ['device:read'],
    });
  });

  it('asks the staff policy with the session facts and the organization of each membership', async () => {
    const isStaff = vi.fn((candidate: StaffCandidate) => candidate.memberOrganizationIds.includes('org-staff'));
    const operatorAudience = new OperatorAudienceService(new DesignationOperatorPolicy(), {
      staffOrganizationId: () => 'org-staff',
      isStaff,
    });

    const permissions = await permissionsByOrganization({
      operatorAudience,
      sessionOnlyFacts: { sessionProviderId: 'org-idp', sessionCreatedAt: SESSION_START },
      onStaffHost: true,
      memberships: [membership('org-staff', false, 'role-owner'), membership('org-tenant', false, 'role-owner')],
    });

    expect(permissions).toEqual({
      'org-staff': ['device:read', 'member:read', 'scope-probe:read'],
      'org-tenant': ['device:read', 'member:read'],
    });
    expect(isStaff.mock.calls.map(([candidate]) => candidate)).toEqual(
      ['org-staff', 'org-tenant'].map((organizationId) => ({
        userId: 'u1',
        memberOrganizationIds: [organizationId],
        authType: 'session',
        sessionProviderId: 'org-idp',
        sessionCreatedAt: SESSION_START,
        onStaffHost: true,
        staffKey: false,
      })),
    );
  });

  describe('with a staff rule: a session, on the staff hostname, from the SSO provider of the staff organization', () => {
    const STAFF_ORG = 'org-staff';
    const staffRule = ssoStaffRuleFor(STAFF_ORG);
    const staffSession: SessionFacts = {
      sessionProviderId: organizationSsoProviderId(STAFF_ORG),
      sessionCreatedAt: SESSION_START,
    };
    const ownerInBoth = [membership(STAFF_ORG, false, 'role-owner'), membership('org-tenant', false, 'role-owner')];
    const WITH_THE_KEY = ['device:read', 'member:read', 'scope-probe:read'];
    const TENANT_ONLY = ['device:read', 'member:read'];

    const listWith = (opts: Parameters<typeof build>[0]) =>
      permissionsByOrganization({
        operatorAudience: new OperatorAudienceService(new DesignationOperatorPolicy(), staffRule),
        memberships: ownerInBoth,
        ...opts,
      });

    it('returns the operator-scope key for the staff organization membership of a staff session only', async () => {
      const permissions = await listWith({ sessionOnlyFacts: staffSession, onStaffHost: true });

      expect(permissions).toEqual({ [STAFF_ORG]: WITH_THE_KEY, 'org-tenant': TENANT_ONLY });
    });

    it('returns no operator-scope key to the same session facts on the customer hostname', async () => {
      const permissions = await listWith({ sessionOnlyFacts: staffSession, onStaffHost: false });

      expect(permissions).toEqual({ [STAFF_ORG]: TENANT_ONLY, 'org-tenant': TENANT_ONLY });
    });

    it.each([
      ['the SSO provider of another organization', organizationSsoProviderId('org-tenant')],
      ['no SSO provider', null],
    ])('returns no operator-scope key to a session from %s', async (_, sessionProviderId) => {
      const permissions = await listWith({
        sessionOnlyFacts: { sessionProviderId, sessionCreatedAt: SESSION_START },
        onStaffHost: true,
      });

      expect(permissions).toEqual({ [STAFF_ORG]: TENANT_ONLY, 'org-tenant': TENANT_ONLY });
    });

    it('returns no operator-scope key when the context holds no session facts', async () => {
      const permissions = await listWith({ sessionOnlyFacts: undefined, onStaffHost: true });

      expect(permissions).toEqual({ [STAFF_ORG]: TENANT_ONLY, 'org-tenant': TENANT_ONLY });
    });

    it('returns no operator-scope key to a staff session whose role in the staff organization is not owner-capable', async () => {
      const permissions = await listWith({
        sessionOnlyFacts: staffSession,
        onStaffHost: true,
        memberships: [membership(STAFF_ORG, false, 'role-reader')],
      });

      expect(permissions).toEqual({ [STAFF_ORG]: ['device:read'] });
    });
  });
});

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
