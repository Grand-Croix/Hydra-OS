import { useQuery } from '@tanstack/react-query';
import { bootPollInterval } from './boot-poll';
import { diagnosticsKeys, useDiagnosticsApi } from './use-diagnostics-api';

export function useBootTrailQuery(device: { id: string; status: string | null }) {
  const api = useDiagnosticsApi();
  return useQuery({
    queryKey: diagnosticsKeys.bootTrail(device.id),
    queryFn: () => api.bootTrail(device.id),
    refetchInterval: ({ state }) => bootPollInterval(device.status, state.data?.bootExpected.expected ?? null),
  });
}
