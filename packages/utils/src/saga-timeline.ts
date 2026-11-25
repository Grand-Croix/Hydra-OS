import { BOOT_STEP_BUDGET_MS } from './boot-budget';
import {
  clock,
  eventSkewMs,
  groupSagaRuns,
  isSagaPlanManifestRow,
  isTerminalStatus,
  SAGA_OUTCOME_STEP_NAMES,
  sagaRunOutcome,
  type SagaOrigin,
  type SagaRunOutcome,
  type SagaStepEvent,
} from './saga-runs';
import { HUB_STEP_GROUPS, type SagaPlanManifest, type SagaPlanStep } from './step-groups';

/** `open` while the job runs or is not known; `completed` once it succeeded; `ended` when it failed or stopped. */
export type SagaJobState = 'open' | 'completed' | 'ended';
export type ExecutionStatus = 'complete' | 'running' | 'failed' | 'retried' | 'stopped' | 'waiting';
// the fold never emits skipped: a producer with an explicit skip semantic sets it on a step it chose not to run
export const TIMELINE_STATUSES = [
  'complete',
  'running',
  'failed',
  'stopped',
  'skipped',
  'waiting',
  'upcoming',
  'not_run',
] as const;
export type TimelineStatus = (typeof TIMELINE_STATUSES)[number];
export type RunStatus = 'running' | 'failed' | 'stopped' | 'complete';

export interface TimelineEvent extends SagaStepEvent {
  deadlineAtMs?: number | null;
}

export interface StepExecution {
  attempt: number;
  status: ExecutionStatus;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  deadlineAtMs: number | null;
  budgetMs: number | null;
  result: unknown;
  error: string | null;
  skewMs: number | null;
}

export interface TimelineStep {
  key: string;
  sagaName: string;
  stepName: string;
  operation: string | null;
  origin: SagaOrigin;
  groupId: string | null;
  status: TimelineStatus;
  executions: StepExecution[];
  latest: StepExecution | null;
  attemptCount: number;
  budgetMs: number | null;
}

export interface TimelineGroup {
  key: string;
  id: string | null;
  status: TimelineStatus;
  steps: TimelineStep[];
  doneCount: number;
  startedAt: string | null;
  endedAt: string | null;
}

export interface TimelineRun {
  key: string;
  sagaName: string;
  planned: boolean;
  groups: TimelineGroup[];
  steps: TimelineStep[];
  outcome: SagaRunOutcome | null;
  status: RunStatus;
  doneCount: number;
  startedAt: string | null;
  endedAt: string | null;
  running: TimelineStep | null;
  failed: TimelineStep | null;
  stopped: TimelineStep | null;
}

export interface SagaTimelineFold {
  runs: TimelineRun[];
  hasRunning: boolean;
}

export interface FoldTimelineOptions {
  jobState: SagaJobState;
  readManifest: (result: unknown) => SagaPlanManifest | null;
}

const BOOT_BUDGETS: ReadonlyMap<string, number> = new Map(Object.entries(BOOT_STEP_BUDGET_MS));

function lastWhere<T>(items: readonly T[], test: (item: T) => boolean): T | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item !== undefined && test(item)) return item;
  }
  return null;
}

function staticBudgetMs(stepName: string): number | null {
  return BOOT_BUDGETS.get(stepName) ?? null;
}

function notStarted(jobState: SagaJobState): TimelineStatus {
  return jobState === 'open' ? 'upcoming' : 'not_run';
}

interface ExecutionDraft {
  attempt: number;
  firstAt: string;
  runningAt: string | null;
  terminal: { status: 'complete' | 'failed'; at: string } | null;
  result: unknown;
  error: string | null;
  deadlineAtMs: number | null;
  skewMs: number | null;
}

interface StepDraft {
  key: string;
  sagaName: string;
  stepName: string;
  operation: string | null;
  origin: SagaOrigin;
  executions: ExecutionDraft[];
}

// a running row after the terminal clock is a re-run; one at or before it is the late half of an instant step
function reruns(execution: ExecutionDraft, event: TimelineEvent): boolean {
  return (
    execution.terminal !== null && event.status === 'running' && clock(event.occurredAt) > clock(execution.terminal.at)
  );
}

function absorb(execution: ExecutionDraft, event: TimelineEvent): void {
  if (clock(event.occurredAt) < clock(execution.firstAt)) execution.firstAt = event.occurredAt;
  if (
    event.status === 'running' &&
    (execution.runningAt === null || clock(event.occurredAt) < clock(execution.runningAt))
  ) {
    execution.runningAt = event.occurredAt;
  }
  if (
    isTerminalStatus(event.status) &&
    (execution.terminal === null || clock(event.occurredAt) >= clock(execution.terminal.at))
  ) {
    execution.terminal = { status: event.status, at: event.occurredAt };
  }
  if (event.result !== null && event.result !== undefined) execution.result = event.result;
  if (event.error !== null) execution.error = event.error;
  if (event.deadlineAtMs !== undefined && event.deadlineAtMs !== null) execution.deadlineAtMs = event.deadlineAtMs;
  const skew = (event.origin ?? 'bridge') === 'bridge' ? eventSkewMs(event) : null;
  if (skew !== null && (execution.skewMs === null || Math.abs(skew) > Math.abs(execution.skewMs)))
    execution.skewMs = skew;
}

function draftSteps(events: readonly TimelineEvent[]): StepDraft[] {
  const drafts = new Map<string, StepDraft>();
  for (const event of events) {
    if (SAGA_OUTCOME_STEP_NAMES.has(event.stepName)) continue;
    const key = `${event.sagaName}:${event.stepName}`;
    let draft = drafts.get(key);
    if (draft === undefined) {
      draft = {
        key,
        sagaName: event.sagaName,
        stepName: event.stepName,
        operation: null,
        origin: event.origin ?? 'bridge',
        executions: [],
      };
      drafts.set(key, draft);
    }
    if (draft.operation === null && event.operation) draft.operation = event.operation;
    let execution = lastWhere(draft.executions, (candidate) => candidate.attempt === event.attempt);
    if (execution === null || reruns(execution, event)) {
      execution = {
        attempt: event.attempt,
        firstAt: event.occurredAt,
        runningAt: null,
        terminal: null,
        result: null,
        error: null,
        deadlineAtMs: null,
        skewMs: null,
      };
      draft.executions.push(execution);
    }
    absorb(execution, event);
  }
  return [...drafts.values()];
}

function executionStatus(draft: ExecutionDraft, superseded: boolean, jobState: SagaJobState): ExecutionStatus {
  if (draft.terminal !== null)
    return draft.terminal.status === 'failed' && superseded ? 'retried' : draft.terminal.status;
  if (superseded || jobState === 'ended') return 'stopped';
  return draft.runningAt === null ? 'waiting' : 'running';
}

function settle(drafts: readonly ExecutionDraft[], stepName: string, jobState: SagaJobState): StepExecution[] {
  return drafts.map((draft, index) => {
    const startedAt = draft.runningAt ?? draft.firstAt;
    const endedAt = draft.terminal === null ? null : draft.terminal.at;
    const elapsed = endedAt === null ? null : clock(endedAt) - clock(startedAt);
    return {
      attempt: draft.attempt,
      status: executionStatus(draft, index < drafts.length - 1, jobState),
      startedAt,
      endedAt,
      durationMs: elapsed !== null && Number.isFinite(elapsed) ? Math.max(0, elapsed) : null,
      deadlineAtMs: draft.deadlineAtMs,
      budgetMs:
        draft.deadlineAtMs === null ? staticBudgetMs(stepName) : Math.max(0, draft.deadlineAtMs - clock(startedAt)),
      result: draft.result,
      error: draft.error,
      skewMs: draft.skewMs,
    };
  });
}

function toStep(draft: StepDraft, jobState: SagaJobState): TimelineStep {
  const executions = settle(draft.executions, draft.stepName, jobState);
  const latest = executions.at(-1) ?? null;
  return {
    key: draft.key,
    sagaName: draft.sagaName,
    stepName: draft.stepName,
    operation: draft.operation,
    origin: draft.origin,
    groupId: null,
    status: latest === null ? notStarted(jobState) : latest.status === 'retried' ? 'failed' : latest.status,
    executions,
    latest,
    attemptCount: new Set(executions.map((execution) => execution.attempt)).size,
    budgetMs: latest === null ? staticBudgetMs(draft.stepName) : latest.budgetMs,
  };
}

function upcomingStep(sagaName: string, planStep: SagaPlanStep, jobState: SagaJobState): TimelineStep {
  return {
    key: `${sagaName}:${planStep.step_name}`,
    sagaName,
    stepName: planStep.step_name,
    operation: planStep.operation,
    origin: 'bridge',
    groupId: planStep.group,
    status: notStarted(jobState),
    executions: [],
    latest: null,
    attemptCount: 0,
    budgetMs: staticBudgetMs(planStep.step_name),
  };
}

function firstStartMs(step: TimelineStep): number | null {
  const first = step.executions[0];
  return first === undefined ? null : clock(first.startedAt);
}

function insertionIndex(ordered: readonly TimelineStep[], startMs: number | null): number {
  if (startMs === null) return ordered.length;
  let index = 0;
  ordered.forEach((candidate, position) => {
    const candidateStart = firstStartMs(candidate);
    if (candidateStart !== null && candidateStart <= startMs) index = position + 1;
  });
  return index;
}

function plannedSteps(
  manifest: SagaPlanManifest,
  observed: readonly TimelineStep[],
  sagaName: string,
  jobState: SagaJobState,
): TimelineStep[] {
  const names = new Set(manifest.steps.map((planStep) => planStep.step_name));
  const seen = new Map(observed.filter((step) => step.sagaName === sagaName).map((step) => [step.stepName, step]));
  const ordered = manifest.steps.map((planStep): TimelineStep => {
    const step = seen.get(planStep.step_name);
    if (step === undefined) return upcomingStep(sagaName, planStep, jobState);
    return { ...step, groupId: planStep.group, operation: step.operation ?? planStep.operation };
  });
  const tail: TimelineStep[] = [];
  for (const step of observed) {
    if (step.sagaName === sagaName && names.has(step.stepName)) continue;
    const hubGroup = HUB_STEP_GROUPS.get(step.stepName);
    if (hubGroup !== undefined) {
      tail.push({ ...step, groupId: hubGroup });
      continue;
    }
    const index = insertionIndex(ordered, firstStartMs(step));
    const neighbor = ordered[index - 1] ?? ordered[0];
    ordered.splice(index, 0, { ...step, groupId: neighbor === undefined ? null : neighbor.groupId });
  }
  return [...ordered, ...tail];
}

// skipped is a non-failing end like complete: a group reads skipped only when every step was skipped
export function aggregateStatus(steps: readonly TimelineStep[]): TimelineStatus {
  const has = (status: TimelineStatus) => steps.some((step) => step.status === status);
  if (has('failed')) return 'failed';
  if (has('stopped')) return 'stopped';
  if (has('running') || has('waiting')) return 'running';
  if (steps.every((step) => step.status === 'upcoming')) return 'upcoming';
  if (steps.every((step) => step.status === 'not_run')) return 'not_run';
  if (steps.every((step) => step.status === 'skipped')) return 'skipped';
  if (has('not_run')) return 'stopped';
  return has('upcoming') ? 'running' : 'complete';
}

// an open execution ends at the run's last event once the job ended
function span(
  steps: readonly TimelineStep[],
  fallbackEnd: string | null,
): { startedAt: string | null; endedAt: string | null } {
  let startedAt: string | null = null;
  let endedAt: string | null = null;
  let open = false;
  for (const execution of steps.flatMap((step) => step.executions)) {
    if (startedAt === null || clock(execution.startedAt) < clock(startedAt)) startedAt = execution.startedAt;
    if (execution.endedAt === null) open = true;
    else if (endedAt === null || clock(execution.endedAt) > clock(endedAt)) endedAt = execution.endedAt;
  }
  if (startedAt === null) return { startedAt: null, endedAt: null };
  return { startedAt, endedAt: open ? fallbackEnd : endedAt };
}

function makeGroup(key: string, steps: TimelineStep[], fallbackEnd: string | null): TimelineGroup {
  const first = steps[0];
  return {
    key,
    id: first === undefined ? null : first.groupId,
    status: aggregateStatus(steps),
    steps,
    doneCount: steps.filter((step) => step.status === 'complete').length,
    ...span(steps, fallbackEnd),
  };
}

function groupSteps(
  runKey: string,
  steps: TimelineStep[],
  planned: boolean,
  fallbackEnd: string | null,
): TimelineGroup[] {
  if (steps.length === 0) return [];
  if (!planned) return [makeGroup(`${runKey}:0`, steps, fallbackEnd)];
  const groups: TimelineGroup[] = [];
  let bucket: TimelineStep[] = [];
  for (const step of steps) {
    const previous = bucket.at(-1);
    if (previous !== undefined && previous.groupId !== step.groupId) {
      groups.push(makeGroup(`${runKey}:${groups.length}`, bucket, fallbackEnd));
      bucket = [];
    }
    bucket.push(step);
  }
  groups.push(makeGroup(`${runKey}:${groups.length}`, bucket, fallbackEnd));
  return groups;
}

function latestManifest(
  events: readonly TimelineEvent[],
  read: FoldTimelineOptions['readManifest'],
): SagaPlanManifest | null {
  let manifest: SagaPlanManifest | null = null;
  for (const event of events) {
    if (isSagaPlanManifestRow(event.stepName, event.status)) manifest = read(event.result) ?? manifest;
  }
  return manifest;
}

function lastEventAt(events: readonly TimelineEvent[]): string | null {
  let latest: string | null = null;
  for (const event of events) {
    if (latest === null || clock(event.occurredAt) > clock(latest)) latest = event.occurredAt;
  }
  return latest;
}

// a failure the zone controller rewound past waits for its retry, so it is not the run's failure
function awaitRewoundRetries(steps: readonly TimelineStep[], jobState: SagaJobState): TimelineStep[] {
  const starts = steps.flatMap((step) =>
    step.origin === 'bridge' ? step.executions.map((execution) => clock(execution.startedAt)) : [],
  );
  return steps.map((step) => {
    const latest = step.latest;
    if (step.status !== 'failed' || latest === null || latest.endedAt === null) return step;
    const failedAt = clock(latest.endedAt);
    if (!starts.some((start) => start > failedAt)) return step;
    const retried: StepExecution = { ...latest, status: 'retried' };
    return {
      ...step,
      status: notStarted(jobState),
      executions: [...step.executions.slice(0, -1), retried],
      latest: retried,
    };
  });
}

function runStatus(
  running: TimelineStep | null,
  failed: TimelineStep | null,
  stopped: TimelineStep | null,
  outcome: SagaRunOutcome | null,
  jobState: SagaJobState,
): RunStatus {
  if (failed !== null || outcome?.status === 'failed') return 'failed';
  if (stopped !== null || (jobState === 'ended' && outcome === null)) return 'stopped';
  if (running !== null || (jobState === 'open' && outcome === null)) return 'running';
  return 'complete';
}

function foldRun(
  sagaName: string,
  events: readonly TimelineEvent[],
  index: number,
  options: FoldTimelineOptions,
): TimelineRun {
  const key = `${index}:${sagaName}`;
  const manifest = latestManifest(events, options.readManifest);
  const observed = draftSteps(events).map((draft) => toStep(draft, options.jobState));
  const steps = awaitRewoundRetries(
    manifest === null ? observed : plannedSteps(manifest, observed, sagaName, options.jobState),
    options.jobState,
  );
  const fallbackEnd = options.jobState === 'open' ? null : lastEventAt(events);
  const outcome = sagaRunOutcome(events);
  const running = lastWhere(steps, (step) => step.status === 'running' || step.status === 'waiting');
  const failed = lastWhere(steps, (step) => step.status === 'failed');
  const stopped = lastWhere(steps, (step) => step.status === 'stopped');
  return {
    key,
    sagaName,
    planned: manifest !== null,
    groups: groupSteps(key, steps, manifest !== null, fallbackEnd),
    steps,
    outcome,
    status: runStatus(running, failed, stopped, outcome, options.jobState),
    doneCount: steps.filter((step) => step.status === 'complete').length,
    ...span(steps, fallbackEnd),
    running,
    failed,
    stopped,
  };
}

export function foldSagaTimeline(events: readonly TimelineEvent[], options: FoldTimelineOptions): SagaTimelineFold {
  const runs = groupSagaRuns(events).map((run, index) => foldRun(run.sagaName, run.events, index, options));
  return { runs, hasRunning: runs.some((run) => run.running !== null) };
}
