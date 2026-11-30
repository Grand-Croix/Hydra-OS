import { describe, expect, it, vi } from 'vitest';

import type { ConnectionRegistry } from '@repo/agent-channel-server';
import type { LifecyclePlan } from '../../saga-framework/plan.types';
import { PlanCancelled } from '../../saga-framework/saga-runner.service';
import type { SagaContext } from '../../saga-framework/saga.types';
import { JobStatus } from '../../saga-framework/state.types';
import {
  HydraOsLiveReadinessService,
  type HydraOsLiveReadinessDiagnostic,
  type HydraOsLiveReadinessTiming,
} from '../hydraos-live-readiness.service';
import { waitForHydraOsLiveOrThrow } from '../hydraos-live-wait';
import type { LiveCauseDiagnosticFactoryLike } from '../live-cause.diagnostic';

const PLAN = 'plan-1';
const DEVICE = 'device-1';

function plan(status: JobStatus): LifecyclePlan {
  return {
    plan_id: PLAN,
    device_id: DEVICE,
    job_class: 'commission',
    status,
    created_at: 1_000,
    started_at: 1_000,
    completed_at: null,
    error: null,
    metadata: {},
    steps: [],
  };
}

function ctx(): Pick<SagaContext, 'jobId' | 'deviceId' | 'planId' | 'stepName' | 'publishDeadline'> {
  return { jobId: 'job-1', deviceId: DEVICE, planId: PLAN, stepName: 'wait_for_brokkr_live' };
}

function causes(): LiveCauseDiagnosticFactoryLike {
  const diagnostic: HydraOsLiveReadinessDiagnostic = { ok: false, inconclusive: true };
  return { create: () => async () => diagnostic };
}

function timing(): HydraOsLiveReadinessTiming {
  let clock = 0;
  return {
    initialDelaySeconds: 0,
    maxWaitSeconds: 600,
    pollIntervalSeconds: 5,
    now: () => clock,
    sleep: async (seconds: number) => {
      clock += seconds;
    },
  };
}

function harness(isConnected: () => boolean) {
  const registry = { isConnected: vi.fn(isConnected) } as unknown as ConnectionRegistry;
  const logger = { info: vi.fn(async () => {}), error: vi.fn(async () => {}), warning: vi.fn(async () => {}) };
  const factory = {
    create: async (jobId: string) => new HydraOsLiveReadinessService(jobId, registry, logger, timing()),
  };
  return { registry, logger, factory };
}

describe('waitForHydraOsLiveOrThrow', () => {
  it('ends the wait with PlanCancelled within one poll of the hub cancelling the plan', async () => {
    const { registry, logger, factory } = harness(() => false);
    const statuses = [JobStatus.RUNNING, JobStatus.CANCELLED];
    const getPlan = vi.fn(async () => plan(statuses.shift() ?? JobStatus.CANCELLED));

    await expect(
      waitForHydraOsLiveOrThrow(factory, causes(), () => ({ getPlan }), logger, ctx()),
    ).rejects.toBeInstanceOf(PlanCancelled);

    expect(registry.isConnected).toHaveBeenCalledTimes(1);
    expect(getPlan).toHaveBeenCalledTimes(2);
  });

  it('ends the wait with PlanCancelled when the plan no longer exists', async () => {
    const { registry, logger, factory } = harness(() => false);

    await expect(
      waitForHydraOsLiveOrThrow(factory, causes(), () => ({ getPlan: async () => null }), logger, ctx()),
    ).rejects.toThrow(/no longer exists/);

    expect(registry.isConnected).not.toHaveBeenCalled();
  });

  it('keeps waiting and warns when the plan cannot be re-read', async () => {
    let polls = 0;
    const { logger, factory } = harness(() => {
      polls += 1;
      return polls >= 2;
    });
    const getPlan = vi.fn(async () => {
      throw new Error('redis gone');
    });

    await waitForHydraOsLiveOrThrow(factory, causes(), () => ({ getPlan }), logger, ctx());

    expect(polls).toBe(2);
    expect(logger.warning).toHaveBeenCalledWith(expect.stringContaining('redis gone'), { jobId: 'job-1' });
  });

  it('polls without re-reading anything when no plan reader is bound', async () => {
    let polls = 0;
    const { logger, factory } = harness(() => {
      polls += 1;
      return polls >= 3;
    });

    await waitForHydraOsLiveOrThrow(factory, causes(), () => null, logger, ctx());

    expect(polls).toBe(3);
    expect(logger.warning).not.toHaveBeenCalled();
  });
});
