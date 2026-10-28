import type { QueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

const itemKey = (id: string) => ['vlan-group', id];

export function useVlanGroup(id: string) {
  const { data, isPending } = tsr.getVlanGroup.useQuery({ queryKey: itemKey(id), queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** Route loader: fills the cache entry `useVlanGroup` reads. */
export async function loadVlanGroup(queryClient: QueryClient, id: string) {
  const response = await queryClient.fetchQuery({
    queryKey: itemKey(id),
    queryFn: () => tsr.getVlanGroup.query({ params: { id } }),
  });
  if (response.status !== 200) throw new Error('Failed to load VLAN group');
  return response.body;
}

export function invalidateVlanGroup(queryClient: QueryClient, id: string) {
  return queryClient.invalidateQueries({ queryKey: itemKey(id) });
}
