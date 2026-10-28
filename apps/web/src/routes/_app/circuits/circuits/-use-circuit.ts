import { useQueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';
import { isCircuitQuery } from '~/lib/query-keys';

export function useCircuit(id: string) {
  const { data, isPending } = tsr.getCircuit.useQuery({
    queryKey: ['circuit', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

/** Refetches the circuit, the circuit lists and the provider and type counts after a write. */
export function useRefreshCircuits() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ predicate: isCircuitQuery });
}
