import type { PluginRequestContext } from './request-context';

/** Spec helper. Every `require*` method passes, `hasPermission` is false, `isOperatorAudience` follows `isInstanceOperator`
 * and `buildAuditPayload` reads the fields; pass your own `vi.fn()` through `overrides` to assert on a call. @experimental */
export function createTestRequestContext(overrides: Partial<PluginRequestContext> = {}): PluginRequestContext {
  const isInstanceOperator = overrides.isInstanceOperator ?? false;
  const ctx: PluginRequestContext = {
    userId: 'user-1',
    email: 'user@example.com',
    firstName: 'Test',
    lastName: 'User',
    organizationId: 'org-1',
    role: 'Admin',
    isInstanceOperator,
    authType: 'session',
    requestId: 'req-1',
    isStaff: false,
    isOperatorAudience: isInstanceOperator,
    permissions: new Set(),
    requirePermission: () => undefined,
    hasPermission: () => false,
    requireInstanceOperator: () => undefined,
    requireOperator: () => undefined,
    requireStaff: () => undefined,
    requireSessionAuth: () => undefined,
    buildAuditPayload: (extra = {}) => ({
      triggeredBy: ctx.userId,
      triggeredByEmail: ctx.email,
      organizationId: ctx.organizationId,
      requestId: ctx.requestId,
      isStaff: ctx.isStaff,
      extra,
    }),
    ...overrides,
  };
  return ctx;
}
