import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { AuthType, type IdentityContext } from '../../auth/identity-context';
import { DesignationOperatorPolicy } from '../../common/authz/operator-policy';
import type { HubStaffPolicy } from '../../common/authz/staff-policy';
import { ContextService } from '../../common/context/context.service';
import { HostPluginRequestContext } from '../host-plugin-request-context';

class StaffPolicyStub implements HubStaffPolicy {
  constructor(private readonly options: { bound: boolean; staff?: boolean }) {}

  isBound(): boolean {
    return this.options.bound;
  }

  staffOrganizationId(): string | null {
    return this.options.bound ? 'staff-org' : null;
  }

  isStaff(): boolean {
    return this.options.staff === true;
  }
}

function sessionIdentity(
  overrides: Partial<{
    role: string;
    orgId: string;
    email: string;
    userId: string;
    permissions: Set<string>;
    isInstanceOperator: boolean;
  }> = {},
): IdentityContext {
  return {
    authType: AuthType.Session,
    role: (overrides.role ?? 'Member') as IdentityContext['role'],
    organizationId: overrides.orgId ?? 'org-1',
    organization: {
      id: overrides.orgId ?? 'org-1',
      isInstanceOperator: overrides.isInstanceOperator === true,
    } as IdentityContext['organization'],
    permissions: overrides.permissions ?? new Set<string>(),
    session: {
      user: {
        id: overrides.userId ?? 'user-1',
        email: overrides.email ?? 'caller@example.com',
        firstName: 'First',
        lastName: 'Last',
      },
      session: { createdAt: new Date('2026-01-01T00:00:00Z') },
    },
  } as unknown as IdentityContext;
}

function apiKeyIdentity(orgId = 'org-1'): IdentityContext {
  return {
    authType: AuthType.ApiKey,
    role: 'Admin' as IdentityContext['role'],
    organizationId: orgId,
    organization: { id: orgId } as IdentityContext['organization'],
    apiKey: { id: 'ak-1', userId: 'user-1' },
    user: { id: 'user-1', email: 'apikey@example.com', firstName: 'Api', lastName: 'Key' },
  } as unknown as IdentityContext;
}

function runWith(
  identity: IdentityContext | undefined,
  body: (ctx: HostPluginRequestContext) => void,
  staffPolicy: HubStaffPolicy = new StaffPolicyStub({ bound: false }),
): void {
  const contextService = new ContextService(new DesignationOperatorPolicy(), staffPolicy);
  const requestCtx = new HostPluginRequestContext(contextService, staffPolicy);
  contextService.run({ requestId: 'req-1', identity }, () => body(requestCtx));
}

describe('HostPluginRequestContext', () => {
  it('returns identity fields for a session-authenticated caller', () => {
    runWith(sessionIdentity({ userId: 'u-7', email: 'a@b.com', orgId: 'org-x' }), (ctx) => {
      expect(ctx.userId).toBe('u-7');
      expect(ctx.email).toBe('a@b.com');
      expect(ctx.firstName).toBe('First');
      expect(ctx.lastName).toBe('Last');
      expect(ctx.organizationId).toBe('org-x');
      expect(ctx.authType).toBe('session');
    });
  });

  it('reports authType "api-key" for API key auth', () => {
    runWith(apiKeyIdentity(), (ctx) => {
      expect(ctx.authType).toBe('api-key');
      expect(ctx.email).toBe('apikey@example.com');
    });
  });

  it('throws UnauthorizedException when no identity is bound', () => {
    runWith(undefined, (ctx) => {
      expect(() => ctx.userId).toThrow(UnauthorizedException);
      expect(() => ctx.email).toThrow(UnauthorizedException);
      expect(() => ctx.organizationId).toThrow(UnauthorizedException);
    });
  });

  it('requirePermission permits a held permission and rejects a missing one', () => {
    runWith(sessionIdentity({ permissions: new Set(['zone:read']) }), (ctx) => {
      expect(() => ctx.requirePermission('zone', 'read')).not.toThrow();
      expect(() => ctx.requirePermission('zone', 'delete')).toThrow(ForbiddenException);
    });
  });

  it('requireSessionAuth allows session callers, rejects API key callers', () => {
    runWith(sessionIdentity(), (ctx) => {
      expect(() => ctx.requireSessionAuth()).not.toThrow();
    });
    runWith(apiKeyIdentity(), (ctx) => {
      expect(() => ctx.requireSessionAuth()).toThrow(ForbiddenException);
    });
  });

  it('exposes the request id, the permission set and hasPermission', () => {
    runWith(sessionIdentity({ permissions: new Set(['zone:read']) }), (ctx) => {
      expect(ctx.requestId).toBe('req-1');
      expect([...ctx.permissions]).toEqual(['zone:read']);
      expect(ctx.hasPermission('zone', 'read')).toBe(true);
      expect(ctx.hasPermission('zone', 'delete')).toBe(false);
    });
  });

  it('builds an audit payload with the caller data under extra', () => {
    runWith(sessionIdentity(), (ctx) => {
      expect(ctx.buildAuditPayload({ reason: 'probe' })).toEqual({
        triggeredBy: 'user-1',
        triggeredByEmail: 'caller@example.com',
        organizationId: 'org-1',
        requestId: 'req-1',
        isStaff: false,
        extra: { reason: 'probe' },
      });
      expect(ctx.buildAuditPayload({ triggeredBy: 'spoofed' })).toMatchObject({
        triggeredBy: 'user-1',
        extra: { triggeredBy: 'spoofed' },
      });
    });
  });

  it('requireStaff rejects a caller who is not staff and passes staff', () => {
    runWith(sessionIdentity(), (ctx) => {
      expect(ctx.isStaff).toBe(false);
      expect(() => ctx.requireStaff()).toThrow(new ForbiddenException('This action is restricted to staff'));
    });
    runWith(
      sessionIdentity(),
      (ctx) => {
        expect(ctx.isStaff).toBe(true);
        expect(() => ctx.requireStaff()).not.toThrow();
      },
      new StaffPolicyStub({ bound: true, staff: true }),
    );
  });

  describe('requireOperator', () => {
    it('allows instance operators without an admin-org grant', () => {
      runWith(sessionIdentity({ isInstanceOperator: true, orgId: 'tenant-org' }), (ctx) => {
        expect(() => ctx.requireOperator()).not.toThrow();
        expect(() => ctx.requireOperator({ adminOrganizationId: '' })).not.toThrow();
      });
    });

    it('allows the configured admin organization when the id is set and matches', () => {
      runWith(sessionIdentity({ orgId: 'admin-org' }), (ctx) => {
        expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).not.toThrow();
      });
    });

    it('allows an API key of the configured admin organization', () => {
      runWith(apiKeyIdentity('admin-org'), (ctx) => {
        expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).not.toThrow();
      });
    });

    it('rejects when neither grant applies', () => {
      runWith(sessionIdentity({ orgId: 'tenant-org' }), (ctx) => {
        expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).toThrow(ForbiddenException);
      });
      runWith(apiKeyIdentity('tenant-org'), (ctx) => {
        expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).toThrow(ForbiddenException);
      });
    });

    it('rejects when adminOrganizationId is empty even if the caller org id is empty', () => {
      runWith(sessionIdentity({ orgId: '' }), (ctx) => {
        expect(() => ctx.requireOperator({ adminOrganizationId: '' })).toThrow(ForbiddenException);
        expect(() => ctx.requireOperator()).toThrow(ForbiddenException);
      });
    });

    it('fails closed with UnauthorizedException when request identity is missing', () => {
      runWith(undefined, (ctx) => {
        expect(() => ctx.requireOperator()).toThrow(UnauthorizedException);
        expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).toThrow(UnauthorizedException);
      });
    });
  });

  describe('requireOperator with a bound staff policy', () => {
    it('passes staff', () => {
      runWith(
        sessionIdentity({ orgId: 'tenant-org' }),
        (ctx) => {
          expect(ctx.isOperatorAudience).toBe(true);
          expect(() => ctx.requireOperator()).not.toThrow();
        },
        new StaffPolicyStub({ bound: true, staff: true }),
      );
    });

    it('rejects a member of the admin organization who is not staff', () => {
      runWith(
        sessionIdentity({ orgId: 'admin-org' }),
        (ctx) => {
          expect(ctx.isOperatorAudience).toBe(false);
          expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).toThrow(ForbiddenException);
        },
        new StaffPolicyStub({ bound: true }),
      );
    });

    it('keeps the admin-organization grant for an API key of the admin organization', () => {
      runWith(
        apiKeyIdentity('admin-org'),
        (ctx) => {
          expect(ctx.isOperatorAudience).toBe(false);
          expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).not.toThrow();
        },
        new StaffPolicyStub({ bound: true }),
      );
    });

    it('rejects an API key of another organization', () => {
      runWith(
        apiKeyIdentity('tenant-org'),
        (ctx) => {
          expect(() => ctx.requireOperator({ adminOrganizationId: 'admin-org' })).toThrow(ForbiddenException);
        },
        new StaffPolicyStub({ bound: true }),
      );
    });

    it('rejects an API key when the plugin names no admin organization', () => {
      runWith(
        apiKeyIdentity(''),
        (ctx) => {
          expect(() => ctx.requireOperator({ adminOrganizationId: '' })).toThrow(ForbiddenException);
          expect(() => ctx.requireOperator()).toThrow(ForbiddenException);
        },
        new StaffPolicyStub({ bound: true }),
      );
    });

    it('still passes the instance operator', () => {
      runWith(
        sessionIdentity({ isInstanceOperator: true, orgId: 'operator-org' }),
        (ctx) => {
          expect(ctx.isOperatorAudience).toBe(true);
          expect(() => ctx.requireOperator()).not.toThrow();
        },
        new StaffPolicyStub({ bound: true }),
      );
    });
  });
});
