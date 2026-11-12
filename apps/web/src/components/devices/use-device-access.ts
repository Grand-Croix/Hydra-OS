import { usePermissions } from '~/hooks/use-permissions';

/** An action is hidden only once permissions exclude it; while they load, render it disabled via `pending`. */
export function useDeviceAccess(): { pending: boolean; canEdit: boolean; canDecommission: boolean } {
  const { can, isLoading } = usePermissions();
  return {
    pending: isLoading,
    canEdit: isLoading || can('device', 'update'),
    canDecommission: isLoading || can('device', 'delete'),
  };
}
