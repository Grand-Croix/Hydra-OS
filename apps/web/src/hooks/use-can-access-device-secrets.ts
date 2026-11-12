import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { usePermissions } from '~/hooks/use-permissions';

/** Mirrors the hub's device-secret guard: the instance operator only, and a role holding `device-secret:access`. */
export function useCanAccessDeviceSecrets(): { canAccess: boolean; isPending: boolean } {
  const { isInstanceOperator, isPending } = useIsInstanceOperator();
  const { can, isLoading } = usePermissions();
  return { canAccess: isInstanceOperator && can('device-secret', 'access'), isPending: isPending || isLoading };
}
