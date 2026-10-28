import type { QueryClient } from '@tanstack/react-query';

export function invalidateColocationZones(queryClient: QueryClient, facilityId: string, colocationId: string) {
  return Promise.all(
    [
      ['colocation-zones', colocationId],
      ['colocation', facilityId, colocationId],
      ['colocations', facilityId],
      ['facility', facilityId],
      ['facilities'],
      ['zones'],
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}
