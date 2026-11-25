import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';

/** The caller holds each permission of the catalog. False while the catalog is not known. */
export function useIsOwnerCapableActor() {
  const { permissions } = usePermissions();
  const query = tsr.listPermissions.useQuery({ queryKey: ['permissions'] });
  const catalog = query.data?.status === 200 ? query.data.body : [];
  return {
    isOwnerCapableActor:
      catalog.length > 0 && catalog.every(({ resource, action }) => permissions.has(`${resource}:${action}`)),
    isLoading: query.isLoading,
  };
}
