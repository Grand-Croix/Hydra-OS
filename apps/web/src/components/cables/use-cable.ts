import type { QueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

export const CABLES_KEY = ['dcim-cables'];
const itemKey = (id: string) => ['dcim-cable', id];

export function useCable(id: string) {
  const { data, isPending } = tsr.getDcimCable.useQuery({ queryKey: itemKey(id), queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** Route loader: fills the cache entry `useCable` reads. */
export async function loadCable(queryClient: QueryClient, id: string) {
  const response = await queryClient.fetchQuery({
    queryKey: itemKey(id),
    queryFn: () => tsr.getDcimCable.query({ params: { id } }),
  });
  if (response.status !== 200) throw new Error('Failed to load cable');
  return response.body;
}

export function invalidateCable(queryClient: QueryClient, id: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: itemKey(id) }),
    queryClient.invalidateQueries({ queryKey: CABLES_KEY }),
  ]);
}
