import { describe, expect, it, vi } from 'vitest';

import type { SagaContext } from '../../saga-framework/saga.types';
import { RunBenchmarksStep } from '../steps/run-benchmarks.step';

function makeContext(stepResults: Record<string, unknown>): SagaContext {
  return {
    planId: 'plan-1',
    stepName: 'run_benchmarks',
    deviceId: 'dev-1',
    payload: { device_id: 'dev-1', benchmark_type: 'all' },
    jobId: 'job-1',
    attempt: 1,
    metadata: {},
    stepResults,
  };
}

function makeStep() {
  const runBenchmarks = vi.fn().mockResolvedValue({ gpu_burn_passed: true, nccl_passed: true });
  const create = vi.fn().mockResolvedValue({ runBenchmarks });
  return { step: new RunBenchmarksStep({ create }), create, runBenchmarks };
}

describe('RunBenchmarksStep', () => {
  it('skips without touching the agent when check_gpus found no usable GPUs', async () => {
    const { step, create } = makeStep();
    const result = await step.execute(makeContext({ check_gpus: { gpu_count: 0, skip_benchmarks: true } }));
    expect(result).toEqual({ skipped: true, reason: 'No usable NVIDIA GPUs' });
    expect(create).not.toHaveBeenCalled();
  });

  it('skips when Confidential Compute is enabled', async () => {
    const { step, create } = makeStep();
    const result = await step.execute(
      makeContext({
        check_gpus: { gpu_count: 8, skip_benchmarks: false },
        check_cc_mode: { cc_enabled: true, skip_benchmarks: true },
      }),
    );
    expect(result).toEqual({ skipped: true, reason: 'Confidential Compute enabled' });
    expect(create).not.toHaveBeenCalled();
  });

  it('runs the benchmarks when GPUs are present and CC is off', async () => {
    const { step, runBenchmarks } = makeStep();
    const result = await step.execute(
      makeContext({ check_gpus: { gpu_count: 8, skip_benchmarks: false }, check_cc_mode: { cc_enabled: false } }),
    );
    expect(runBenchmarks).toHaveBeenCalledWith({ deviceId: 'dev-1', benchmarkType: 'all', duration: '30m' });
    expect(result).toEqual({ gpu_burn_passed: true, nccl_passed: true });
  });

  it('runs the benchmarks when the check_gpus result is absent', async () => {
    const { step, runBenchmarks } = makeStep();
    await step.execute(makeContext({}));
    expect(runBenchmarks).toHaveBeenCalledOnce();
  });
});
