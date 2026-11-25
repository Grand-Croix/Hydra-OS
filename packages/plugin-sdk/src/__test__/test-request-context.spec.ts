import { describe, expect, it, vi } from 'vitest';

import { createTestRequestContext } from '../testing';

describe('createTestRequestContext', () => {
  it('returns the documented defaults', () => {
    const ctx = createTestRequestContext();
    expect({
      userId: ctx.userId,
      email: ctx.email,
      firstName: ctx.firstName,
      lastName: ctx.lastName,
      organizationId: ctx.organizationId,
      role: ctx.role,
      isInstanceOperator: ctx.isInstanceOperator,
      authType: ctx.authType,
      requestId: ctx.requestId,
      isStaff: ctx.isStaff,
      isOperatorAudience: ctx.isOperatorAudience,
      permissions: ctx.permissions,
      hasPermission: ctx.hasPermission('device', 'read'),
    }).toEqual({
      userId: 'user-1',
      email: 'user@example.com',
      firstName: 'Test',
      lastName: 'User',
      organizationId: 'org-1',
      role: 'Admin',
      isInstanceOperator: false,
      authType: 'session',
      requestId: 'req-1',
      isStaff: false,
      isOperatorAudience: false,
      permissions: new Set(),
      hasPermission: false,
    });
  });

  it('lets an override replace a field and a method', () => {
    const requirePermission = vi.fn();
    const ctx = createTestRequestContext({ organizationId: 'org-9', isInstanceOperator: true, requirePermission });
    ctx.requirePermission('device', 'read');
    expect(ctx.organizationId).toBe('org-9');
    expect(ctx.isInstanceOperator).toBe(true);
    expect(requirePermission).toHaveBeenCalledWith('device', 'read');
    expect(ctx.buildAuditPayload({ reason: 'probe' })).toEqual({
      triggeredBy: 'user-1',
      triggeredByEmail: 'user@example.com',
      organizationId: 'org-9',
      requestId: 'req-1',
      isStaff: false,
      extra: { reason: 'probe' },
    });
  });

  it('puts an instance operator in the operator audience when the caller does not set the audience', () => {
    expect(createTestRequestContext({ isInstanceOperator: true }).isOperatorAudience).toBe(true);
    expect(createTestRequestContext({ isInstanceOperator: false }).isOperatorAudience).toBe(false);
  });

  it('keeps an operator audience that the caller sets', () => {
    expect(createTestRequestContext({ isInstanceOperator: true, isOperatorAudience: false }).isOperatorAudience).toBe(
      false,
    );
    expect(createTestRequestContext({ isInstanceOperator: false, isOperatorAudience: true }).isOperatorAudience).toBe(
      true,
    );
  });

  it('gives methods that return undefined and do not throw', () => {
    const ctx = createTestRequestContext();
    expect(ctx.requirePermission('device', 'read')).toBeUndefined();
    expect(ctx.requireInstanceOperator()).toBeUndefined();
    expect(ctx.requireOperator()).toBeUndefined();
    expect(ctx.requireStaff()).toBeUndefined();
    expect(ctx.requireSessionAuth()).toBeUndefined();
  });
});
