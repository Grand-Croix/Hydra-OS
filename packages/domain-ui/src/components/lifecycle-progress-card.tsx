import type { LifecycleJobSummary } from '@repo/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Label } from '@repo/ui/components/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@repo/ui/components/select';
import { Skeleton } from '@repo/ui/components/skeleton';
import { ListChecks } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { isForbiddenError } from '../hooks/api-errors';
import { OPEN_JOB_POLL_MS } from '../hooks/poll-intervals';
import { useJobTimeline, type TimelineJob } from '../hooks/saga-timeline';
import { useDiagnosticsApi, type LifecycleJobsScope } from '../hooks/use-diagnostics-api';
import { formatDate, useLifecycleJobs } from './job-history-columns';
import { JobStepsPane, NO_JOB_EVENTS_ACCESS_MESSAGE } from './job-steps-pane';
import { SagaStepFocus } from './saga-step-focus';

export const JOBS_PAGE = { query: { page: 1, pageSize: 20 } };
export const JOBS_UNAVAILABLE_MESSAGE = 'The lifecycle jobs could not be loaded.';

export interface LifecycleProgressCardProps {
  scope: LifecycleJobsScope;
  title: string;
  description?: string;
  /** Shown when the scope holds no job. */
  emptyText?: string;
  /** The job to open; without it the newest job in the scope opens. */
  jobId?: string;
  /** Renter view: no results, raw JSON, reasons or log links. */
  redact?: boolean;
}

export function LifecycleProgressCard({
  scope,
  title,
  description,
  emptyText = 'No lifecycle job has run yet.',
  jobId,
  redact = false,
}: LifecycleProgressCardProps) {
  const { gates } = useDiagnosticsApi();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="h-5 w-5" />
          {title}
        </CardTitle>
        {description !== undefined && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {gates.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <LifecycleProgress scope={scope} emptyText={emptyText} jobId={jobId} redact={redact} />
        )}
      </CardContent>
    </Card>
  );
}

// mounted once the gates settle: the job binding follows them while the list query key does not
function LifecycleProgress({
  scope,
  emptyText,
  jobId,
  redact,
}: {
  scope: LifecycleJobsScope;
  emptyText: string;
  jobId: string | undefined;
  redact: boolean;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [anyInFlight, setAnyInFlight] = useState(false);
  const selectId = useId();
  const jobs = useLifecycleJobs(JOBS_PAGE, scope, { refetchInterval: anyInFlight ? OPEN_JOB_POLL_MS : false });

  useEffect(() => {
    setAnyInFlight(jobs.rows.some((row) => row.completedAt === null));
  }, [jobs.rows]);

  useEffect(() => {
    setPickedId(null);
  }, [jobId]);

  if (jobs.isPending) return <Skeleton className="h-40 w-full" />;
  if (jobs.isError) {
    return (
      <p className="text-muted-foreground text-sm">
        {isForbiddenError(jobs.error) ? NO_JOB_EVENTS_ACCESS_MESSAGE : JOBS_UNAVAILABLE_MESSAGE}
      </p>
    );
  }

  // the list arrives newest first (the server's default sort), so the first row is the current job
  const wantedId = pickedId ?? jobId;
  const selected = wantedId === undefined ? jobs.rows[0] : jobs.rows.find((row) => row.id === wantedId);
  if (selected === undefined) {
    // an attempt older than the listed page still opens by id; its summary is simply not shown
    if (jobId !== undefined && pickedId === null) return <JobProgress key={jobId} jobId={jobId} redact={redact} />;
    return <p className="text-muted-foreground text-sm">{emptyText}</p>;
  }

  return (
    <div className="space-y-4">
      {jobs.rows.length > 1 && (
        <div className="flex items-center gap-2">
          <Label htmlFor={selectId}>Job</Label>
          <Select value={selected.id} onValueChange={setPickedId}>
            <SelectTrigger id={selectId} className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {jobs.rows.map((row) => (
                <SelectItem key={row.id} value={row.id}>
                  {jobLabel(row)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <JobProgress
        key={selected.id}
        jobId={selected.id}
        job={{ inFlight: selected.completedAt === null, phase: selected.phase }}
        redact={redact}
      />
    </div>
  );
}

// no device id anywhere below: a renter card must not become a path to device-scoped reads
function JobProgress({ jobId, job, redact }: { jobId: string; job?: TimelineJob; redact: boolean }) {
  const state = useJobTimeline(jobId, job);
  const run = state.kind === 'ready' ? state.timeline.runs.at(-1) : undefined;
  return (
    <div className="space-y-4">
      {run !== undefined && <SagaStepFocus run={run} redact={redact} />}
      <JobStepsPane state={state} redact={redact} focusShown={run !== undefined} />
    </div>
  );
}

function jobLabel(job: LifecycleJobSummary): string {
  return `${job.jobType} · ${formatDate(job.createdAt)}`;
}
