import { ExecutionContext } from '@nestjs/common';
import { vi } from 'vitest';

// Same request object is returned on every getRequest() call so tests can read
// back what the guard wrote onto it (e.g. `req.user`, which `@CurrentSessionUser()` reads).
export function makeContextWithRequest(headers: Record<string, string> = {}) {
  const request: { headers: Record<string, string>; user?: { id?: string } } = { headers };
  const context = {
    getHandler: vi.fn(),
    getClass: vi.fn(),
    switchToHttp: vi.fn().mockReturnValue({
      getRequest: vi.fn().mockReturnValue(request),
    }),
  } as unknown as ExecutionContext;
  return { context, request };
}
