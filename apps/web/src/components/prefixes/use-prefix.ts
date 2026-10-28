import { tsr } from '~/lib/api';

export function usePrefix(id: string) {
  const { data, isPending } = tsr.getPrefix.useQuery({ queryKey: ['prefix', id], queryData: { params: { id } } });
  return { item: data?.status === 200 ? data.body : null, isPending };
}
