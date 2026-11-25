import type { QueryClient } from '@tanstack/react-query';

import { SSO_SESSION_REQUIRED_ERROR } from '@repo/api-client';
import { isRecord } from '@repo/utils';

// a value in the query cache, so the cache clear of an organization switch or a sign-out also drops the flag
export const SSO_SESSION_REQUIRED_QUERY_KEY = ['sso-session-required'] as const;

export function isSsoSessionRequiredResponse(value: unknown): boolean {
  return (
    isRecord(value) && value.status === 403 && isRecord(value.body) && value.body.error === SSO_SESSION_REQUIRED_ERROR
  );
}

export function markSsoSessionRequired(queryClient: QueryClient, value: unknown): void {
  if (isSsoSessionRequiredResponse(value)) queryClient.setQueryData(SSO_SESSION_REQUIRED_QUERY_KEY, true);
}
