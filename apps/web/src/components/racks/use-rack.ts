import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';

export function useRack(id: string) {
  const { data, isPending } = tsr.getDcimRack.useQuery({
    queryKey: ['dcim-rack', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** An action hides only once permissions are known to exclude it; while they load it shows disabled. */
export function useRackActions() {
  const { can, isLoading } = usePermissions();
  return {
    showsEdit: isLoading || can('dcim', 'update'),
    showsDelete: isLoading || can('dcim', 'delete'),
    disabled: isLoading,
  };
}
