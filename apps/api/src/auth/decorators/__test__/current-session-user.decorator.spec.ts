import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { resolveCurrentSessionUser } from '../current-session-user.decorator';

function makeExecutionContext(request: { user?: { id?: string } | null }): ExecutionContext {
  return {
    switchToHttp: vi.fn().mockReturnValue({
      getRequest: vi.fn().mockReturnValue(request),
    }),
  } as unknown as ExecutionContext;
}

describe('CurrentSessionUser decorator', () => {
  it('returns request.user when populated', () => {
    const request = { user: { id: 'test-user-id' } };
    expect(resolveCurrentSessionUser(request as never)).toBe(request.user);
    // Sanity: the ExecutionContext path resolves the same request.
    expect(resolveCurrentSessionUser(makeExecutionContext({ user: { id: 'test-user-id' } }).switchToHttp().getRequest())).toMatchObject({ id: 'test-user-id' });
  });

  it('throws UnauthorizedException when request.user is missing', () => {
    expect(() => resolveCurrentSessionUser({} as never)).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when request.user is null', () => {
    expect(() => resolveCurrentSessionUser({ user: null } as never)).toThrow(UnauthorizedException);
  });
});
