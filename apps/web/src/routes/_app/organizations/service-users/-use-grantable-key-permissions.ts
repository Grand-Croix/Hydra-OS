import { useMemo } from 'react';

import type { ServiceUser } from '@repo/api-client';
import { useSession } from '@repo/auth/client';
import { isRecord } from '@repo/utils';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { mintableServiceUserPermissions, rolePermissionKeys } from './-service-user-scope';

export function useGrantableKeyPermissions(serviceUser: ServiceUser) {
  const { data: session } = useSession();
  const activeOrgId =
    isRecord(session?.session) && typeof session.session.activeOrganizationId === 'string'
      ? session.session.activeOrganizationId
      : undefined;
  const { permissions: actorPermissions } = usePermissions();

  const permissionsQuery = tsr.listPermissions.useQuery({ queryKey: ['permissions'] });
  const rolesQuery = tsr.listOrganizationRoles.useQuery({
    queryKey: ['organization-roles', activeOrgId],
    enabled: !!activeOrgId,
  });
  const catalogLoaded = permissionsQuery.data?.status === 200 && rolesQuery.data?.status === 200;
  const catalogFailed =
    permissionsQuery.isError ||
    rolesQuery.isError ||
    (permissionsQuery.data !== undefined && permissionsQuery.data.status !== 200) ||
    (rolesQuery.data !== undefined && rolesQuery.data.status !== 200);
  const catalogReady = catalogLoaded && !catalogFailed;
  const catalogFetching = permissionsQuery.isFetching || rolesQuery.isFetching;
  const isPermissionCatalogAuthoritative = catalogReady && !catalogFetching;

  const grantablePermissions = useMemo(() => {
    const catalog = permissionsQuery.data?.status === 200 ? permissionsQuery.data.body : [];
    const roles = rolesQuery.data?.status === 200 ? rolesQuery.data.body : [];
    const role = roles.find(({ id }) => id === serviceUser.roleId);
    return mintableServiceUserPermissions(catalog, actorPermissions, rolePermissionKeys(role));
  }, [permissionsQuery.data, rolesQuery.data, serviceUser.roleId, actorPermissions]);

  return { grantablePermissions, catalogReady, catalogFetching, isPermissionCatalogAuthoritative, catalogFailed };
}
