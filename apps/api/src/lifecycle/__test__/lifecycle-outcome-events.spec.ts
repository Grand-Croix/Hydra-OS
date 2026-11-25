// Proves outcome events carry the device, durationMs from the job's first dispatch and a reason code for each failure source.
import type { EventDevice } from '@hydrahost/plugin-sdk';
import { JobType, LifecycleJobPhase, RequestSource } from '@repo/database';
import { LifecycleJobRecord } from '@repo/lifecycle';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emitLifecycleOutcome, failureReason, jobDurationMs } from '../lifecycle-outcome-events';

const DISPATCHED_AT = new Date('2026-11-16T12:00:00.000Z');

const DEVICE: EventDevice = {
  serverId: 'server-1',
  role: 'Server',
  serverRole: 'compute',
  status: 'ACTIVE',
  lifecycleStatus: 'INVENTORY',
  powerStatus: 'On',
  zoneId: 'zone-1',
  supplierOrganizationId: 'org-supplier-1',
  vendor: 'Supermicro',
  model: 'SYS-821GE-TNHR',
  architecture: 'x86_64',
  cpuVendor: 'Intel',
  cpuModel: 'Intel Xeon Platinum 8480+',
  cpuCount: 2,
  cpuCores: 112,
  gpuVendor: 'NVIDIA',
  gpuModel: 'NVIDIA H100 80GB HBM3',
  gpuArchitecture: 'Hopper',
  gpuCount: 8,
  gpuMemoryMb: 81_559,
  memoryMb: 2_097_152,
  storageDriveCount: 8,
  storageBytes: 30_720_000_000_000,
  teeCapable: 'CAPABLE',
  teeEnabled: false,
  vpcCapable: true,
  ecoMode: false,
  isListed: true,
  isInterruptible: false,
  hourlyPrice: 24,
  floorHourlyPrice: 18.5,
  createdAt: '2026-01-15T00:00:00.000Z',
};

function job(phase: LifecycleJobPhase, dispatchedAt: Date | null, error: string | null = null): LifecycleJobRecord {
  return LifecycleJobRecord.build({
    id: 'job-1',
    jobType: JobType.Provision,
    phase,
    deviceId: 'device-1',
    deploymentId: 'dep-1',
    organizationId: 'org-1',
    performedBy: 'user-1',
    source: RequestSource.API,
    payload: {},
    dispatchedAt,
    error,
  });
}

function bus() {
  return { emit: vi.fn(), on: vi.fn(), off: vi.fn() };
}

describe('lifecycle outcome events', () => {
  afterEach(() => vi.useRealTimers());

  it('measures durationMs from the first dispatch', () => {
    expect(
      jobDurationMs(job(LifecycleJobPhase.COMPLETED, DISPATCHED_AT), new Date('2026-11-16T12:10:00.000Z')),
    ).toBe(600_000);
  });

  it('reads null durationMs for a job that never dispatched', () => {
    expect(jobDurationMs(job(LifecycleJobPhase.ABORTED, null))).toBeNull();
  });

  it.each([
    [LifecycleJobPhase.FAILED, 'dispatch_failed', 'dispatch_failed'],
    [LifecycleJobPhase.FAILED, 'bridge_failed', 'bridge_failed'],
    [LifecycleJobPhase.FAILED, 'deadline_exceeded', 'deadline_exceeded'],
    [LifecycleJobPhase.ABORTED, 'dispatch_failed', 'aborted'],
    [LifecycleJobPhase.ABORTED, 'bridge_failed', 'aborted'],
    [LifecycleJobPhase.ABORTED, 'deadline_exceeded', 'deadline_exceeded'],
  ] as const)('maps %s from %s to reason %s', (phase, cause, reason) => {
    expect(failureReason(phase, cause)).toBe(reason);
  });

  it('emits lifecycle.completed with the device and durationMs', () => {
    vi.useFakeTimers({ now: new Date('2026-11-16T12:05:00.000Z') });
    const eventBus = bus();
    emitLifecycleOutcome(eventBus, job(LifecycleJobPhase.COMPLETED, DISPATCHED_AT), 'bridge_failed', DEVICE);
    expect(eventBus.emit.mock.calls).toEqual([
      [
        'lifecycle.completed',
        {
          jobId: 'job-1',
          jobType: JobType.Provision,
          deviceId: 'device-1',
          deploymentId: 'dep-1',
          organizationId: 'org-1',
          device: DEVICE,
          durationMs: 300_000,
        },
      ],
    ]);
  });

  it('emits lifecycle.failed with the reason and durationMs', () => {
    vi.useFakeTimers({ now: new Date('2026-11-16T12:00:30.000Z') });
    const eventBus = bus();
    emitLifecycleOutcome(eventBus, job(LifecycleJobPhase.FAILED, DISPATCHED_AT, 'boom'), 'deadline_exceeded', null);
    expect(eventBus.emit).toHaveBeenCalledWith(
      'lifecycle.failed',
      expect.objectContaining({
        aborted: false,
        reason: 'deadline_exceeded',
        durationMs: 30_000,
        error: 'boom',
        device: null,
      }),
    );
  });

  it('keeps the first dispatch time when a resume retry re-walks DISPATCHED', () => {
    const record = job(LifecycleJobPhase.AUTHORIZING, DISPATCHED_AT);
    record.dispatch();
    expect(record.data.dispatchedAt).toEqual(DISPATCHED_AT);
  });

  it('stamps the dispatch time on a first dispatch', () => {
    vi.useFakeTimers({ now: DISPATCHED_AT });
    const record = job(LifecycleJobPhase.AUTHORIZING, null);
    record.dispatch();
    expect(record.data.dispatchedAt).toEqual(DISPATCHED_AT);
  });
});
