import type { QueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

const itemKey = (id: string) => ['vlan', id];

export function useVlan(id: string) {
  const { data, isPending } = tsr.getVlan.useQuery({ queryKey: itemKey(id), queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** Route loader: fills the cache entry `useVlan` reads. */
export async function loadVlan(queryClient: QueryClient, id: string) {
  const response = await queryClient.fetchQuery({
    queryKey: itemKey(id),
    queryFn: () => tsr.getVlan.query({ params: { id } }),
  });
  if (response.status !== 200) throw new Error('Failed to load VLAN');
  return response.body;
}

export function invalidateVlan(queryClient: QueryClient, id: string) {
  return queryClient.invalidateQueries({ queryKey: itemKey(id) });
}
