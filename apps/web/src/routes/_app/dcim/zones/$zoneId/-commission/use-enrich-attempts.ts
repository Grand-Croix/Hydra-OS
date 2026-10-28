import { queryOptions, skipToken, useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  BootReadinessFinding,
  LifecycleJobEvent,
  LifecycleJobEventsResponse,
  LifecycleJobSummary,
} from '@repo/api-client';
import { useLifecycleJobs } from '@repo/domain-ui/components/job-history-columns';
import { JOBS_PAGE } from '@repo/domain-ui/components/lifecycle-progress-card';
import { BOOT_TRAIL_POLL_MS, OPEN_JOB_POLL_MS } from '@repo/domain-ui/hooks/poll-intervals';
import { diagnosticsKeys, useDiagnosticsApi } from '@repo/domain-ui/hooks/use-diagnostics-api';
import { sagaRunOutcome } from '@repo/utils';

import { readStored, storageFor, StringByKeySchema, writeStored } from './model';

const NO_EVENTS: LifecycleJobEvent[] = [];
const NO_FINDINGS: BootReadinessFinding[] = [];

export interface EnrichAttempt {
  jobId: string;
  /** Null while the attempts list does not hold the job: before its first poll, or once it scrolled off the page. */
  job: LifecycleJobSummary | null;
  events: LifecycleJobEvent[];
}

const combineEvents = (results: UseQueryResult<LifecycleJobEventsResponse>[]): LifecycleJobEvent[][] =>
  results.map((result) => result.data?.data ?? NO_EVENTS);

// the list is one page, newest first; a job it no longer holds has settled once its events carry the saga outcome row
function isOpen(job: LifecycleJobSummary | null, events: readonly LifecycleJobEvent[]): boolean {
  return job === null ? sagaRunOutcome(events) === null : job.completedAt === null;
}

// the enrichment job carries no BMC address, so the row it belongs to is remembered here for the browser session
export function useEnrichAttempts(zoneId: string) {
  const api = useDiagnosticsApi();
  const session = storageFor('session');
  const attemptsKey = `commissioning:attempts:${zoneId}`;
  const [attemptByKey, setAttemptByKey] = useState<Record<string, string>>(() =>
    readStored(session, attemptsKey, StringByKeySchema, {}),
  );
  useEffect(() => writeStored(session, attemptsKey, attemptByKey), [session, attemptsKey, attemptByKey]);

  const jobIds = useMemo(() => [...new Set(Object.values(attemptByKey))], [attemptByKey]);
  const [anyOpen, setAnyOpen] = useState(jobIds.length > 0);
  const jobs = useLifecycleJobs(JOBS_PAGE, { zoneId }, { refetchInterval: anyOpen ? OPEN_JOB_POLL_MS : false });
  const jobById = useMemo(() => new Map(jobs.rows.map((row) => [row.id, row])), [jobs.rows]);

  const eventsByIndex = useQueries({
    queries: jobIds.map((jobId) =>
      queryOptions({
        queryKey: diagnosticsKeys.jobEvents(jobId),
        queryFn: () => api.jobEvents(jobId),
        refetchInterval: (query) =>
          isOpen(jobById.get(jobId) ?? null, query.state.data?.data ?? NO_EVENTS) ? OPEN_JOB_POLL_MS : false,
      }),
    ),
    combine: combineEvents,
  });

  const byJobId = useMemo(() => {
    const map = new Map<string, EnrichAttempt>();
    jobIds.forEach((jobId, index) => {
      map.set(jobId, { jobId, job: jobById.get(jobId) ?? null, events: eventsByIndex[index] ?? NO_EVENTS });
    });
    return map;
  }, [jobIds, jobById, eventsByIndex]);

  useEffect(() => {
    setAnyOpen([...byJobId.values()].some((attempt) => isOpen(attempt.job, attempt.events)));
  }, [byJobId]);

  const attemptFor = useCallback(
    (key: string): EnrichAttempt | null => {
      const jobId = attemptByKey[key];
      return jobId === undefined ? null : (byJobId.get(jobId) ?? null);
    },
    [attemptByKey, byJobId],
  );

  const start = useCallback((key: string, jobId: string) => {
    setAttemptByKey((prev) => ({ ...prev, [key]: jobId }));
  }, []);

  return {
    attemptFor,
    byJobId,
    start,
    anyOpen,
    isPending: jobs.isPending,
    unreadablePolls: jobs.failureCount,
  };
}

// the readiness card reads the same key, so the page adds an observer rather than a second request
export function useZoneReadinessFindings(zoneId: string): BootReadinessFinding[] {
  const { zoneReadiness } = useDiagnosticsApi();
  const query = useQuery({
    queryKey: diagnosticsKeys.zoneReadiness(zoneId),
    queryFn: zoneReadiness === undefined ? skipToken : () => zoneReadiness(zoneId),
    refetchInterval: BOOT_TRAIL_POLL_MS,
  });
  return query.data?.findings ?? NO_FINDINGS;
}
