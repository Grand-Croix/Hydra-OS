import type { Interceptor } from '@connectrpc/connect';

import type { BearerTokenSource } from './credential';

// Reads the source per call so a rotated credential reaches already-built transports.
export function bearerTokenInterceptor(credentials: BearerTokenSource): Interceptor {
  return (next) => async (req) => {
    req.header.set('authorization', `Bearer ${credentials.current()}`);
    return next(req);
  };
}
