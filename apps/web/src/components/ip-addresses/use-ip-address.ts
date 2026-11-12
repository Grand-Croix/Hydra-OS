import { tsr } from '~/lib/api';

export function useIpAddress(id: string) {
  const { data, isPending } = tsr.getIpAddress.useQuery({
    queryKey: ['ip-address', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}
