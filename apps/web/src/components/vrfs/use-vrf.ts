import type { QueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';
import { loadDetailItem } from '~/lib/load-detail';

const itemKey = (id: string) => ['vrf', id];

export function useVrf(id: string) {
  const { data, isPending } = tsr.getVrf.useQuery({ queryKey: itemKey(id), queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export function loadVrf(queryClient: QueryClient, id: string) {
  return loadDetailItem(queryClient, 'VRF', {
    queryKey: itemKey(id),
    queryFn: () => tsr.getVrf.query({ params: { id } }),
  });
}

export function invalidateVrf(queryClient: QueryClient, id: string) {
  return queryClient.invalidateQueries({ queryKey: itemKey(id) });
}
