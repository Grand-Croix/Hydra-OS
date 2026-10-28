import { type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { InstanceOperatorGuard } from '../operator.guard';

function makeContext(overrides: Partial<PluginRequestContext> = {}): PluginRequestContext {
  return {
    userId: 'user-1',
    email: 'op@brokkr.local',
    firstName: 'Op',
    lastName: 'Erator',
    organizationId: 'org-1',
    role: 'Owner',
    isInstanceOperator: true,
    authType: 'session',
    requirePermission: vi.fn(),
    requireInstanceOperator: vi.fn(),
    requireSessionAuth: vi.fn(),
    ...overrides,
  };
}

describe('InstanceOperatorGuard', () => {
  it('invokes requireInstanceOperator and allows an operator', () => {
    const ctx = makeContext();
    expect(new InstanceOperatorGuard(ctx).canActivate()).toBe(true);
    expect(ctx.requireInstanceOperator).toHaveBeenCalledTimes(1);
  });

  it('propagates the throw from a non-operator context', () => {
    const ctx = makeContext({
      isInstanceOperator: false,
      requireInstanceOperator: vi.fn(() => {
        throw new ForbiddenException();
      }),
    });
    expect(() => new InstanceOperatorGuard(ctx).canActivate()).toThrow(ForbiddenException);
  });
});
