import { REDIS_ACL_MANAGEMENT_DISABLED_ERROR } from '@repo/api-client';

/** Feature-off is a 503 carrying a specific `error` code; any other 503 (e.g. the database is down) is transient. */
export function isRedisAclManagementDisabled(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error) || error.status !== 503) return false;
  const body = 'body' in error ? error.body : undefined;
  return (
    typeof body === 'object' && body !== null && 'error' in body && body.error === REDIS_ACL_MANAGEMENT_DISABLED_ERROR
  );
}
