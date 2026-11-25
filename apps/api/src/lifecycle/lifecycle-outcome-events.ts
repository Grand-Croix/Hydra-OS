import type { EventDevice, PluginEventBus } from '@hydrahost/plugin-sdk';
import { JobType, LifecycleJobPhase } from '@repo/database';
import type { LifecycleFailureReason, LifecycleJobRecord } from '@repo/lifecycle';

/** Where a FAILED job's failure came from; the caller knows, the job row does not. */
export type LifecycleFailureCause = Exclude<LifecycleFailureReason, 'aborted'>;

/** An abort reads `aborted` unless a deadline ended it. */
export function failureReason(phase: LifecycleJobPhase, cause: LifecycleFailureCause): LifecycleFailureReason {
  return phase === LifecycleJobPhase.ABORTED && cause !== 'deadline_exceeded' ? 'aborted' : cause;
}

export function jobDurationMs(job: LifecycleJobRecord, now: Date = new Date()): number | null {
  const dispatchedAt = job.data.dispatchedAt;
  return dispatchedAt ? Math.max(0, now.getTime() - dispatchedAt.getTime()) : null;
}

/** Emits the job-type-agnostic outcome event for a job that has reached a terminal phase; no-op otherwise. */
export function emitLifecycleOutcome(
  eventBus: PluginEventBus,
  job: LifecycleJobRecord,
  cause: LifecycleFailureCause,
  device: EventDevice | null,
): void {
  const outcome = {
    jobId: job.data.id,
    jobType: job.data.jobType,
    deviceId: job.data.deviceId,
    deploymentId: job.data.deploymentId,
    organizationId: job.data.organizationId,
    device,
    durationMs: jobDurationMs(job),
  };
  switch (job.data.phase) {
    case LifecycleJobPhase.COMPLETED:
      eventBus.emit('lifecycle.completed', outcome);
      return;
    case LifecycleJobPhase.FAILED:
      eventBus.emit('lifecycle.failed', {
        ...outcome,
        aborted: false,
        reason: failureReason(job.data.phase, cause),
        error: job.data.error ?? 'lifecycle job failed',
      });
      return;
    case LifecycleJobPhase.ABORTED:
      eventBus.emit('lifecycle.failed', {
        ...outcome,
        aborted: true,
        reason: failureReason(job.data.phase, cause),
        error: job.data.error ?? 'lifecycle job aborted',
      });
      return;
  }
}

/** Commission runs on the legacy Job table, whose id is the device id; it has no deployment, tenant or dispatch time. */
export function emitCommissionOutcome(
  eventBus: PluginEventBus,
  jobId: string,
  outcome: { status: 'completed' } | { status: 'failed'; reason: LifecycleFailureReason; error: string },
  device: EventDevice | null,
): void {
  const base = {
    jobId,
    jobType: JobType.Commission,
    deviceId: jobId,
    deploymentId: null,
    organizationId: null,
    device,
    durationMs: null,
  };
  if (outcome.status === 'completed') eventBus.emit('lifecycle.completed', base);
  else
    eventBus.emit('lifecycle.failed', {
      ...base,
      aborted: outcome.reason === 'aborted',
      reason: outcome.reason,
      error: outcome.error,
    });
}
