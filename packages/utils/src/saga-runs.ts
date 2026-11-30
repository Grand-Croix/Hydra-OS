export type SagaOrigin = 'bridge' | 'hub';
export type SagaOutcomeStatus = 'complete' | 'failed';

/** Structural rather than the api-client type: this package has no workspace dependencies. */
export interface SagaStepEvent {
  sagaName: string;
  stepName: string;
  operation?: string | null;
  eventType: string;
  status: string;
  result?: unknown;
  error: string | null;
  attempt: number;
  occurredAt: string;
  recordedAt: string;
  origin?: SagaOrigin;
}

export type SagaRunEvent = Pick<
  SagaStepEvent,
  'sagaName' | 'stepName' | 'status' | 'attempt' | 'origin' | 'occurredAt'
>;

export interface SagaRun<E extends SagaRunEvent> {
  sagaName: string;
  events: E[];
}

export interface SagaRunOutcome {
  status: SagaOutcomeStatus;
  at: string;
  error: string | null;
}

export const SAGA_PLAN_STEP_NAME = '__plan__';
export const HYDRAOS_LIVE_CHECK_STEP = 'brokkr_live_check';
export const HYDRAOS_LIVE_CHECK_OPERATION = 'Check Hydra OS Live readiness';
export const HYDRAOS_LIVE_WAIT_STEP = 'wait_for_brokkr_live';
export const HYDRAOS_LIVE_WAIT_OPERATION = 'Wait for Hydra OS Live';

/** Rows that close a saga instead of describing a step: the job.completed row and the plan-level failure. */
export const SAGA_OUTCOME_STEP_NAMES: ReadonlySet<string> = new Set(['(saga)', SAGA_PLAN_STEP_NAME]);

/** The plan manifest: the `__plan__` row the zone controller sends as running once, before the first step. */
export function isSagaPlanManifestRow(stepName: string, status: string): boolean {
  return stepName === SAGA_PLAN_STEP_NAME && status === 'running';
}
export const TERMINAL_STEP_STATUSES: ReadonlySet<string> = new Set<SagaOutcomeStatus>(['complete', 'failed']);

export function isTerminalStatus(status: string): status is SagaOutcomeStatus {
  return TERMINAL_STEP_STATUSES.has(status);
}

function attemptKey(event: Pick<SagaRunEvent, 'stepName' | 'attempt'>): string {
  return `${event.stepName}:${event.attempt}`;
}

export function clock(iso: string): number {
  return new Date(iso).getTime();
}

/** Consecutive runs, not one bucket per name; hub rows carry their own sagaName and join the run around them. */
export function groupSagaRuns<E extends SagaRunEvent>(events: readonly E[]): SagaRun<E>[] {
  const runs: SagaRun<E>[] = [];
  let finished = new Map<string, number>();
  let openedByHub = false;
  const open = (event: E) => {
    runs.push({ sagaName: event.sagaName, events: [event] });
    finished = new Map();
  };
  for (const event of events) {
    const current = runs.at(-1);
    if (event.origin === 'hub') {
      if (current) current.events.push(event);
      else {
        open(event);
        openedByHub = true;
      }
      continue;
    }
    if (!current) open(event);
    else if (openedByHub) {
      current.sagaName = event.sagaName;
      current.events.push(event);
    } else if (current.sagaName !== event.sagaName || startsNewRun(event, current.events, finished)) open(event);
    else current.events.push(event);
    openedByHub = false;
    if (isTerminalStatus(event.status)) finished.set(attemptKey(event), clock(event.occurredAt));
  }
  return runs;
}

/** A running row at or before its attempt's terminal clock is the late half of an instant step, not a restart. */
function restartsAttempt(event: SagaRunEvent, finished: ReadonlyMap<string, number>): boolean {
  const endedAt = finished.get(attemptKey(event));
  if (endedAt === undefined) return false;
  return !(event.status === 'running' && clock(event.occurredAt) <= endedAt);
}

function isOutcomeRow(event: SagaRunEvent): boolean {
  return SAGA_OUTCOME_STEP_NAMES.has(event.stepName) && isTerminalStatus(event.status);
}

/** A plan row or a re-run step opens a new run only after the outcome row, so a resent manifest and a rewind stay in their run. */
function startsNewRun(
  event: SagaRunEvent,
  events: readonly SagaRunEvent[],
  finished: ReadonlyMap<string, number>,
): boolean {
  const opensRun = isSagaPlanManifestRow(event.stepName, event.status) || restartsAttempt(event, finished);
  return opensRun && events.some(isOutcomeRow);
}

/** The run footer: the last terminal outcome row, or null while the saga is still going. */
export function sagaRunOutcome(events: readonly SagaStepEvent[]): SagaRunOutcome | null {
  let outcome: SagaRunOutcome | null = null;
  for (const event of events) {
    if (SAGA_OUTCOME_STEP_NAMES.has(event.stepName) && isTerminalStatus(event.status)) {
      outcome = { status: event.status, at: event.occurredAt, error: event.error };
    }
  }
  return outcome;
}

/** Hub ingest clock minus the event clock, in milliseconds; null when either clock does not parse. */
export function eventSkewMs(event: { occurredAt: string; recordedAt: string }): number | null {
  const skew = clock(event.recordedAt) - clock(event.occurredAt);
  return Number.isNaN(skew) ? null : skew;
}
