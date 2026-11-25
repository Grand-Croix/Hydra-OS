import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import type { CommissioningProgressItem } from '@repo/api-client';

import { commissioningKeys, useCommissioningApi } from './commissioning-api';

import { PROGRESS_POLL_INTERVAL_MS } from './model';

export function useCommissionProgress(zoneId: string) {
  const queryClient = useQueryClient();

  const api = useCommissioningApi();
  const progressQuery = useQuery({
    queryKey: commissioningKeys.progress(zoneId),
    queryFn: () => api.progress(zoneId),
    refetchInterval: PROGRESS_POLL_INTERVAL_MS,
  });
  const progressItems: CommissioningProgressItem[] = useMemo(
    () => progressQuery.data?.data ?? [],
    [progressQuery.data],
  );

  const refetchProgress = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: commissioningKeys.progress(zoneId) });
  }, [queryClient, zoneId]);

  return { progressItems, refetchProgress };
}
