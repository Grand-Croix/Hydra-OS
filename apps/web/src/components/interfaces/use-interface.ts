import type { QueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

const itemKey = (id: string) => ['dcim-interface', id];

export function useInterface(id: string) {
  const { data, isPending } = tsr.getDcimInterface.useQuery({ queryKey: itemKey(id), queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** Route loader: fills the cache entry `useInterface` reads. */
export async function loadInterface(queryClient: QueryClient, id: string) {
  const response = await queryClient.fetchQuery({
    queryKey: itemKey(id),
    queryFn: () => tsr.getDcimInterface.query({ params: { id } }),
  });
  if (response.status !== 200) throw new Error('Failed to load interface');
  return response.body;
}

export function invalidateInterface(queryClient: QueryClient, id: string) {
  return queryClient.invalidateQueries({ queryKey: itemKey(id) });
}
