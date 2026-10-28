import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import type { CommissioningProgressItem } from '@repo/api-client';

import { tsr } from '~/lib/api';

import { PROGRESS_POLL_INTERVAL_MS } from './model';

export function useCommissionProgress(zoneId: string) {
  const queryClient = useQueryClient();

  const progressQuery = tsr.getCommissioningProgress.useQuery({
    queryKey: ['commissioning-progress', zoneId],
    queryData: { params: { zoneId } },
    refetchInterval: PROGRESS_POLL_INTERVAL_MS,
  });
  const progressItems: CommissioningProgressItem[] = useMemo(
    () => (progressQuery.data?.status === 200 ? (progressQuery.data.body.data ?? []) : []),
    [progressQuery.data],
  );

  const refetchProgress = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['commissioning-progress', zoneId] });
  }, [queryClient, zoneId]);

  return { progressItems, refetchProgress };
}
