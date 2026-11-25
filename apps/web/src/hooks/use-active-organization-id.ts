import { useSession } from '@repo/auth/client';
import { isRecord } from '@repo/utils';

/** `session` is the data of the auth session: the value of `useSession().data`, or of the session atom. */
export function activeOrganizationIdOf(session: unknown): string | undefined {
  return isRecord(session) && isRecord(session.session) && typeof session.session.activeOrganizationId === 'string'
    ? session.session.activeOrganizationId
    : undefined;
}

export function useActiveOrganizationId(): string | undefined {
  const { data: session } = useSession();
  return activeOrganizationIdOf(session);
}
