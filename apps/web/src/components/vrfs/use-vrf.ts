import type { QueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

const itemKey = (id: string) => ['vrf', id];

export function useVrf(id: string) {
  const { data, isPending } = tsr.getVrf.useQuery({ queryKey: itemKey(id), queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** Route loader: fills the cache entry `useVrf` reads. */
export async function loadVrf(queryClient: QueryClient, id: string) {
  const response = await queryClient.fetchQuery({
    queryKey: itemKey(id),
    queryFn: () => tsr.getVrf.query({ params: { id } }),
  });
  if (response.status !== 200) throw new Error('Failed to load VRF');
  return response.body;
}

export function invalidateVrf(queryClient: QueryClient, id: string) {
  return queryClient.invalidateQueries({ queryKey: itemKey(id) });
}
