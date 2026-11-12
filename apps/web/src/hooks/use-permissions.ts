import { useMemo } from 'react';

import { useSession } from '@repo/auth/client';
import { tsr } from '~/lib/api';

export interface ActionGate {
  visible: boolean;
  disabled: boolean;
}

export function usePermissions(): {
  permissions: Set<string>;
  can: (resource: string, action: string) => boolean;
  /** An action hides only once permissions are known to exclude it; while they load it renders disabled, so it does not flash. */
  gate: (resource: string, action: string) => ActionGate;
  isLoading: boolean;
} {
  const { data: session, isPending: isSessionPending } = useSession();
  const activeOrgId = (session?.session as { activeOrganizationId?: string } | undefined)?.activeOrganizationId;

  const { data: organizationsData, isPending: isOrganizationsPending } = tsr.listOrganizations.useQuery({
    queryKey: ['organizations'],
    queryData: { query: { pageSize: 100 } },
  });

  const activeOrg = organizationsData?.body?.data?.find((o) => o.id === activeOrgId);
  const isLoading = isSessionPending || isOrganizationsPending;

  return useMemo(() => {
    const permissions = new Set(activeOrg?.permissions ?? []);
    const can = (resource: string, action: string) => permissions.has(`${resource}:${action}`);
    return {
      permissions,
      can,
      gate: (resource: string, action: string) => ({
        visible: isLoading || can(resource, action),
        disabled: isLoading,
      }),
      isLoading,
    };
  }, [activeOrg?.permissions, isLoading]);
}
