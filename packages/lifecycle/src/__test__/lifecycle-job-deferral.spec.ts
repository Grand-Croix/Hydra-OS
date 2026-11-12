// Proves every entry into DEFERRED records who holds the job, and that claimTransition cannot skip it.
import { ActiveRecordRegistry } from '@repo/active-record';
import { JobType, LifecycleJobPhase, RequestSource } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleJobRecord } from '../lifecycle-job.record';
import { IllegalPhaseTransitionError } from '../lifecycle-state.machine';

function jobAt(phase: LifecycleJobPhase): LifecycleJobRecord {
  return LifecycleJobRecord.build({
    jobType: JobType.Provision,
    source: RequestSource.API,
    organizationId: 'org-1',
    payload: {},
    phase,
  });
}

describe('LifecycleJobRecord.defer', () => {
  it('records the deferring plugin with the DEFERRED phase', () => {
    const job = jobAt(LifecycleJobPhase.AUTHORIZING).defer('operator-hub');
    expect(job.data.phase).toBe(LifecycleJobPhase.DEFERRED);
    expect(job.data.deferredBy).toBe('operator-hub');
  });

  it('records null for a hub hold', () => {
    expect(jobAt(LifecycleJobPhase.AUTHORIZING).defer(null).data.deferredBy).toBeNull();
  });

  it('refuses DEFERRED from a phase the state machine does not allow', () => {
    expect(() => jobAt(LifecycleJobPhase.RUNNING).defer('operator-hub')).toThrow(IllegalPhaseTransitionError);
  });

  it('keeps deferredBy when the job leaves DEFERRED', () => {
    const job = jobAt(LifecycleJobPhase.AUTHORIZING).defer('operator-hub').authorize();
    expect(job.data.phase).toBe(LifecycleJobPhase.AUTHORIZING);
    expect(job.data.deferredBy).toBe('operator-hub');
  });
});

describe('LifecycleJobRecord.claimDeferral', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    ActiveRecordRegistry.configureForTest(null, null);
  });

  it('writes the phase and the deferring plugin behind the phase guard', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    ActiveRecordRegistry.configureForTest({ lifecycleJob: { updateMany } }, null);

    await expect(
      LifecycleJobRecord.claimDeferral('job-1', LifecycleJobPhase.AUTHORIZING, 'operator-hub'),
    ).resolves.toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'job-1', phase: LifecycleJobPhase.AUTHORIZING },
      data: { phase: LifecycleJobPhase.DEFERRED, deferredBy: 'operator-hub' },
    });
  });

  it('returns false when the job left the expected phase', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    ActiveRecordRegistry.configureForTest({ lifecycleJob: { updateMany } }, null);

    await expect(LifecycleJobRecord.claimDeferral('job-1', LifecycleJobPhase.AUTHORIZING, null)).resolves.toBe(false);
  });

  it('rejects an illegal edge without writing', async () => {
    const updateMany = vi.fn();
    ActiveRecordRegistry.configureForTest({ lifecycleJob: { updateMany } }, null);

    await expect(LifecycleJobRecord.claimDeferral('job-1', LifecycleJobPhase.RUNNING, null)).rejects.toThrow(
      IllegalPhaseTransitionError,
    );
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('makes claimTransition refuse DEFERRED without writing', async () => {
    const updateMany = vi.fn();
    ActiveRecordRegistry.configureForTest({ lifecycleJob: { updateMany } }, null);

    await expect(
      LifecycleJobRecord.claimTransition('job-1', LifecycleJobPhase.AUTHORIZING, LifecycleJobPhase.DEFERRED),
    ).rejects.toThrow('claimTransition cannot enter DEFERRED for job job-1: use claimDeferral');
    expect(updateMany).not.toHaveBeenCalled();
  });
});
