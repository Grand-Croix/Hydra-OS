import { createToastingMutationCache } from '@repo/domain-ui/mutation-cache';
import { unwrapErrorMessage } from '@repo/utils';
import type { MutationCache, QueryClient } from '@tanstack/react-query';

import { markSsoSessionRequired } from './sso-session-required';

/** Toasts every mutation's outcome from its meta; getQueryClient is lazy because the cache is built inside the client. */
export function createMutationCache(getQueryClient: () => QueryClient): MutationCache {
  return createToastingMutationCache({
    errorMessage: (error) => unwrapErrorMessage(error, 'Something went wrong'),
    onError: (error) => markSsoSessionRequired(getQueryClient(), error),
  });
}
