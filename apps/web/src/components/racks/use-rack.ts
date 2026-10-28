import { tsr } from '~/lib/api';

export function useRack(id: string) {
  const { data, isPending } = tsr.getDcimRack.useQuery({
    queryKey: ['dcim-rack', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}
