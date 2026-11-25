import { parseSagaPlanManifest, type LifecycleJobEvent } from '@repo/api-client';
import { foldSagaTimeline, type SagaJobState, type SagaTimelineFold } from '@repo/utils';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { isForbiddenError } from './api-errors';
import { STEP_EVENTS_POLL_MS, STEP_TAIL_GRACE_MS } from './poll-intervals';
import { diagnosticsKeys, useDiagnosticsApi } from './use-diagnostics-api';

export interface TimelineJob {
  inFlight: boolean;
  phase: string;
}

// device jobs carry the legacy Job status in phase
const COMPLETED_PHASES: ReadonlySet<string> = new Set(['COMPLETED', 'Completed']);

// an unknown job is never claimed stopped
export function sagaJobState(job: TimelineJob | undefined): SagaJobState {
  if (job === undefined || job.inFlight) return 'open';
  return COMPLETED_PHASES.has(job.phase) ? 'completed' : 'ended';
}

export function foldJobTimeline(events: readonly LifecycleJobEvent[], jobState: SagaJobState): SagaTimelineFold {
  return foldSagaTimeline(events, { jobState, readManifest: parseSagaPlanManifest });
}

export function useSagaTimeline(events: readonly LifecycleJobEvent[], jobState: SagaJobState): SagaTimelineFold {
  return useMemo(() => foldJobTimeline(events, jobState), [events, jobState]);
}

export type JobTimelineState =
  | { kind: 'loading' }
  | { kind: 'forbidden' }
  | { kind: 'error' }
  | { kind: 'ready'; timeline: SagaTimelineFold; eventCount: number; truncated: boolean; cap: number };

const NO_EVENTS: LifecycleJobEvent[] = [];

export function useJobTimeline(jobId: string, job: TimelineJob | undefined): JobTimelineState {
  const api = useDiagnosticsApi();
  const canView = api.gates.can('jobs.view');
  const inFlight = job?.inFlight ?? false;
  const jobState = sagaJobState(job);
  const settledAtRef = useRef<number | null>(null);
  useEffect(() => {
    settledAtRef.current = inFlight ? null : Date.now();
  }, [inFlight]);
  const query = useQuery({
    queryKey: diagnosticsKeys.jobEvents(jobId),
    queryFn: () => api.jobEvents(jobId),
    enabled: canView,
    refetchInterval: ({ state }) => {
      if (inFlight) return STEP_EVENTS_POLL_MS;
      const settledAt = settledAtRef.current;
      if (settledAt === null || Date.now() - settledAt >= STEP_TAIL_GRACE_MS) return false;
      // zone controller step rows can land after the hub marks the job done
      return foldJobTimeline(state.data?.data ?? NO_EVENTS, jobState).hasRunning ? STEP_EVENTS_POLL_MS : false;
    },
  });
  const timeline = useSagaTimeline(query.data?.data ?? NO_EVENTS, jobState);

  if (api.gates.isLoading) return { kind: 'loading' };
  if (!canView) return { kind: 'forbidden' };
  if (query.isError) return isForbiddenError(query.error) ? { kind: 'forbidden' } : { kind: 'error' };
  if (query.data === undefined) return { kind: 'loading' };
  return {
    kind: 'ready',
    timeline,
    eventCount: query.data.data.length,
    truncated: query.data.meta.truncated,
    cap: query.data.meta.cap,
  };
}
