import { ForbiddenException } from '@nestjs/common';
import { AuthType } from 'src/auth/identity-context';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationRolesService } from '../organization-roles.service';

function build(authType: AuthType, ownerCapable = true) {
  const context = {
    organizationId: 'org-1',
    userId: 'actor',
    permissions: new Set(['organization:manage-owners']),
    requireIdentity: { authType },
    buildAuditPayload: vi.fn().mockReturnValue({
      triggeredBy: 'actor',
      triggeredByEmail: 'actor@example.com',
      organizationId: 'org-1',
    }),
    requestId: 'req-1',
    actorFields: vi.fn().mockReturnValue({
      actorType: 'UI',
      actorId: 'actor',
      actorLabel: 'actor@example.com',
      apiKeyId: null,
      apiKeyLabel: null,
    }),
    requestFields: vi.fn().mockReturnValue({
      method: 'POST',
      path: '/api/v1/organizations/roles',
      ipAddress: '203.0.113.9',
      userAgent: 'vitest',
    }),
    finalizeIntents: vi.fn(),
    pushIntent: vi.fn().mockReturnValue('intent-1'),
    requirePermission: vi.fn(),
  };
  const rbac = {
    isOwnerCapable: vi.fn().mockReturnValue(ownerCapable),
    grantOwnerAccess: vi.fn().mockResolvedValue({}),
    revokeOwnerAccess: vi.fn().mockResolvedValue({}),
    transferOwnership: vi.fn().mockResolvedValue({}),
    assignRoleToMember: vi.fn().mockResolvedValue({}),
  };
  const logger = { log: vi.fn() };
  const eventLog = { recordInTransaction: vi.fn().mockResolvedValue(undefined) };
  const prisma = { member: { findUnique: vi.fn().mockResolvedValue(null) } };
  const ssoRepository = { findLockGateInfo: vi.fn().mockResolvedValue(null) };
  const service = new OrganizationRolesService(
    context as never,
    rbac as never,
    eventLog as never,
    logger as never,
    prisma as never,
    ssoRepository as never,
  );
  return { service, context, rbac, logger, eventLog, prisma, ssoRepository };
}

describe('OrganizationRolesService owner-management gates', () => {
  it('rejects API-key auth even when the key carries the reserved permission', async () => {
    const { service, rbac } = build(AuthType.ApiKey);
    await expect(service.grantOwnerAccess('member-1', 'owner-role')).rejects.toThrow(ForbiddenException);
    expect(rbac.grantOwnerAccess).not.toHaveBeenCalled();
  });

  it('rejects a session that is not full-catalog owner-capable', async () => {
    const { service, rbac } = build(AuthType.Session, false);
    await expect(service.revokeOwnerAccess('member-1', 'reader-role')).rejects.toThrow(ForbiddenException);
    expect(rbac.revokeOwnerAccess).not.toHaveBeenCalled();
  });

  it('logs a structured audit payload after grant, revoke, and transfer', async () => {
    const { service, context, logger } = build(AuthType.Session);
    await service.grantOwnerAccess('member-1', 'owner-role');
    await service.revokeOwnerAccess('member-1', 'reader-role');
    await service.transferOwnership({
      sourceMemberId: 'source',
      recipientMemberId: 'recipient',
      ownerRoleId: 'owner-role',
      sourceReplacementRoleId: 'reader-role',
    });
    expect(context.buildAuditPayload).toHaveBeenCalledTimes(3);
    expect(logger.log).toHaveBeenCalledTimes(3);
    for (const [message] of logger.log.mock.calls) {
      expect(() => JSON.parse(message)).not.toThrow();
    }
  });
});

describe('OrganizationRolesService SSO role lock', () => {
  it("rejects assignToMember when the member's role is managed by the organization's IdP role mapping", async () => {
    const { service, rbac, prisma, ssoRepository } = build(AuthType.Session);
    prisma.member.findUnique.mockResolvedValue({ user: { email: 'person@acme.com' } });
    ssoRepository.findLockGateInfo.mockResolvedValue({
      domain: 'acme.com',
      enabled: true,
      rolesClaimName: 'roles',
      roleMappingCount: 1,
    });

    await expect(service.assignToMember('member-1', 'role-2')).rejects.toThrow(
      "This member's role is managed by the organization's identity provider role mapping and must be changed there",
    );
    expect(rbac.assignRoleToMember).not.toHaveBeenCalled();
  });

  it('allows assignToMember when no SSO provider locks the role', async () => {
    const { service, rbac, prisma } = build(AuthType.Session);
    prisma.member.findUnique.mockResolvedValue({ userId: 'target', user: { email: 'person@acme.com' } });
    rbac.assignRoleToMember.mockResolvedValue({ id: 'member-1' });

    await service.assignToMember('member-1', 'role-2');

    expect(rbac.assignRoleToMember).toHaveBeenCalledWith(
      'org-1',
      'member-1',
      'role-2',
      { userId: 'actor', permissions: expect.any(Set) },
      expect.any(Function),
    );
  });
});
