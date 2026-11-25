import type { BootReadinessFinding, LifecycleJobEvent, LifecycleJobSummary } from '@repo/api-client';
import {
  BOOT_CODE,
  BOOT_CODE_LIST,
  BOOT_STEP_BUDGET_MS,
  ENRICH_CLIENT_TIMEOUT_MS,
  formatDuration,
  SAGA_PLAN_STEP_NAME,
  type BootCode,
  type BootWaitStep,
  type StepExecution,
  type TimelineStep,
} from '@repo/utils';
import { z } from 'zod';
import { foldJobTimeline } from './saga-timeline';

export { stepDeadlineAtMs } from './lifecycle-events';

export type OnboardingState =
  | { kind: 'starting' }
  | { kind: 'waiting'; startedAt: number; deadlineAt: number; step: string; operation: string | null }
  | { kind: 'succeeded'; warning: { code: BootCode; message: string } | null }
  | { kind: 'failed'; code: BootCode | null; message: string }
  | { kind: 'gaveUp'; message: string }
  | { kind: 'stopped'; message: string }
  | { kind: 'unknown'; message: string; stillRunning: boolean };

export interface AttemptStateInput {
  /** The attempt's job; null until the first poll lists the job the enrich request returned. */
  job: LifecycleJobSummary | null;
  events: readonly LifecycleJobEvent[];
  /** Findings known for the machine or its zone; the cause when a failed boot wait names none. */
  findings: readonly BootReadinessFinding[];
  now: number;
  /** Whether the hub holds discovery facts for the machine; null when the caller cannot tell. */
  enriched: boolean | null;
  /** Consecutive polls that could not be read; below the threshold the last known state stands. */
  unreadablePolls?: number;
}

export const UNREADABLE_POLLS_FOR_UNKNOWN = 3;
export const NO_DISCOVERY_DATA_MESSAGE = 'Saga finished, no discovery data';
export const STOPPED_MESSAGE = 'Enrichment stopped';

const BootCodeSchema = z.enum(BOOT_CODE_LIST);

// what a wait step leaves in its result when the zone controller decided why the boot never arrived
export const WaitStepReasonSchema = z.object({
  code: BootCodeSchema,
  stage: z.string().nullable(),
  detail: z.string(),
});
export type WaitStepReason = z.infer<typeof WaitStepReasonSchema>;

const ReasonResultSchema = z.object({ reason: WaitStepReasonSchema });

export function waitStepReason(result: unknown): WaitStepReason | null {
  const parsed = ReasonResultSchema.safeParse(result);
  return parsed.success ? parsed.data.reason : null;
}

export function lastWhere<T>(items: readonly T[], test: (item: T) => boolean): T | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item !== undefined && test(item)) return item;
  }
  return undefined;
}

// a code this build's registry does not know has no title or remedy to show, so it reads as no warning
function lastWarning(events: readonly LifecycleJobEvent[]): { code: BootCode; message: string } | null {
  let warning: { code: BootCode; message: string } | null = null;
  for (const event of events) {
    if (event.warning === null) continue;
    const code = BootCodeSchema.safeParse(event.warning.code);
    if (code.success) warning = { code: code.data, message: event.warning.message };
  }
  return warning;
}

type ObservedStep = TimelineStep & { latest: StepExecution };

function isObserved(step: TimelineStep): step is ObservedStep {
  return step.latest !== null;
}

function observedSteps(events: readonly LifecycleJobEvent[]): ObservedStep[] {
  return foldJobTimeline(events, 'open')
    .runs.flatMap((run) => run.steps)
    .filter(isObserved);
}

function runningState(job: LifecycleJobSummary, steps: readonly ObservedStep[], now: number): OnboardingState {
  if (now - Date.parse(job.createdAt) > ENRICH_CLIENT_TIMEOUT_MS) {
    return {
      kind: 'unknown',
      message: `No result ${formatDuration(ENRICH_CLIENT_TIMEOUT_MS / 1000)} after the attempt started`,
      stillRunning: true,
    };
  }
  const running = lastWhere(steps, (step) => step.status === 'running');
  if (running === undefined) return { kind: 'starting' };
  const deadlineAt = running.latest.deadlineAtMs;
  if (deadlineAt === null) return { kind: 'starting' };
  return {
    kind: 'waiting',
    startedAt: Date.parse(running.latest.startedAt),
    deadlineAt,
    step: running.stepName,
    operation: running.operation,
  };
}

const BOOT_WAIT_STEPS: ReadonlySet<string> = new Set(Object.keys(BOOT_STEP_BUDGET_MS));

function isBootWaitStep(stepName: string): stepName is BootWaitStep {
  return BOOT_WAIT_STEPS.has(stepName);
}

function failedState(
  job: LifecycleJobSummary,
  steps: readonly ObservedStep[],
  findings: readonly BootReadinessFinding[],
): OnboardingState {
  const failed = lastWhere(steps, (step) => step.status === 'failed');
  const reason = failed === undefined ? null : waitStepReason(failed.latest.result);
  // a zone finding explains only a boot that never arrived; any other step failed for a reason of its own
  const finding =
    failed !== undefined && isBootWaitStep(failed.stepName)
      ? (findings.find((candidate) => candidate.severity === 'error') ?? null)
      : null;
  const code = reason?.code ?? finding?.code ?? null;
  const message =
    reason?.detail ??
    finding?.message ??
    (failed === undefined
      ? (job.error ?? 'The attempt was aborted before any step failed')
      : `${failed.operation ?? failed.stepName}: ${failed.latest.error ?? job.error ?? 'no detail recorded'}`);
  if (code === BOOT_CODE.imageDownloadFailed) return { kind: 'gaveUp', message };
  return { kind: 'failed', code, message };
}

export function attemptState({
  job,
  events,
  findings,
  now,
  enriched,
  unreadablePolls = 0,
}: AttemptStateInput): OnboardingState {
  const inFlight = job === null || job.completedAt === null;
  if (unreadablePolls >= UNREADABLE_POLLS_FOR_UNKNOWN) {
    return { kind: 'unknown', message: `Status unreadable for ${unreadablePolls} polls`, stillRunning: inFlight };
  }
  if (job === null) return { kind: 'starting' };
  const steps = observedSteps(events);
  if (job.completedAt === null) return runningState(job, steps, now);
  if (job.phase === 'COMPLETED') {
    if (enriched === false) return { kind: 'unknown', message: NO_DISCOVERY_DATA_MESSAGE, stillRunning: false };
    return { kind: 'succeeded', warning: lastWarning(events) };
  }
  // an operator cancel and the lifecycle reaper both abort; neither is a boot the zone could explain
  if (job.phase === 'ABORTED') return { kind: 'stopped', message: job.error ?? STOPPED_MESSAGE };
  return failedState(job, steps, findings);
}

function isTerminalEvent(event: LifecycleJobEvent): boolean {
  if (event.eventType === 'job_completed') return true;
  return event.eventType === 'job_failed' && event.stepName === SAGA_PLAN_STEP_NAME;
}

/** A stand-in summary read off the job's own events, for a job the zone list no longer pages in. */
export function jobFromEvents(jobId: string, events: readonly LifecycleJobEvent[]): LifecycleJobSummary | null {
  const first = events[0];
  if (first === undefined) return null;
  let createdAt = first.occurredAt;
  for (const event of events) {
    if (Date.parse(event.occurredAt) < Date.parse(createdAt)) createdAt = event.occurredAt;
  }
  // the event type decides the phase, as in the hub's nextPhaseForBridge: only the plan-level job_failed row fails
  // the job (a step's job_failed may still be retried), and a job_completed row that did not complete failed
  const terminal = lastWhere(events, isTerminalEvent);
  const phase =
    terminal === undefined
      ? 'RUNNING'
      : terminal.eventType === 'job_completed' && terminal.status === 'complete'
        ? 'COMPLETED'
        : 'FAILED';
  return {
    id: jobId,
    jobType: 'Enrichment',
    phase,
    deviceId: null,
    deploymentId: null,
    source: 'SYSTEM',
    performedBy: null,
    error: phase === 'FAILED' && terminal !== undefined ? terminal.error : null,
    createdAt,
    completedAt: terminal?.occurredAt ?? null,
  };
}
