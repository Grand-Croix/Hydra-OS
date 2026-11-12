import { describe, expect, it, vi } from 'vitest';

import type { SagaContext } from '../../saga-framework/saga.types';
import { CheckCcModeStep } from '../steps/check-cc-mode.step';
import { PrepareScratchStep } from '../steps/prepare-scratch.step';
import { ReportGpuvalStep } from '../steps/report-gpuval.step';
import { RunGpuvalStep } from '../steps/run-gpuval.step';

const PAYLOAD = {
  device_id: 'dev-1',
  test_run_id: 'run-1',
  profile: 'standard',
  tests: ['health', 'burnin'],
  expect_gpus: 8,
  image_prefix: 'p/',
  runner_tag: 'v1.0.0',
  scratch_allowlist: [{ serial: 'S1', wwn: null }],
};
const GPUS_PRESENT = { gpu_count: 8, gpus: ['NVIDIA H100'], skip_benchmarks: false };
const NO_GPUS = { gpu_count: 0, gpus: [], skip_benchmarks: true };
const CC_OFF = { cc_enabled: false };
const CC_ON = { cc_enabled: true, skip_benchmarks: true };
const READY_DISK = { device: 'nvme1n1', serial: 'S1', wwn: null, size_bytes: 1, reused: false };

function context(stepResults: Record<string, unknown>, payload: Record<string, unknown> = PAYLOAD): SagaContext {
  const signal = new AbortController().signal;
  return {
    planId: 'plan-1',
    stepName: 'step',
    deviceId: 'dev-1',
    payload,
    jobId: 'job-1',
    attempt: 1,
    metadata: {},
    stepResults,
    signal,
    workId: 'work-1',
  };
}

describe('CheckCcModeStep', () => {
  it('checks CC mode on the device', async () => {
    const checkCcMode = vi.fn().mockResolvedValue(CC_OFF);
    const create = vi.fn().mockResolvedValue({ checkCcMode });

    expect(await new CheckCcModeStep({ create }).execute(context({ check_gpus: GPUS_PRESENT }))).toEqual(CC_OFF);
    expect(checkCcMode).toHaveBeenCalledWith('dev-1');
  });

  it('skips without creating the service when the device has no usable GPUs', async () => {
    const create = vi.fn();

    expect(await new CheckCcModeStep({ create }).execute(context({ check_gpus: NO_GPUS }))).toEqual({
      skipped: true,
      reason: 'No usable NVIDIA GPUs',
    });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('PrepareScratchStep', () => {
  it('prepares scratch with the allowlist from the payload, with the step job id, signal and work id', async () => {
    const prepareScratch = vi.fn().mockResolvedValue(READY_DISK);
    const create = vi.fn().mockResolvedValue({ prepareScratch });
    const ctx = context({ check_gpus: GPUS_PRESENT, check_cc_mode: CC_OFF });

    expect(await new PrepareScratchStep({ create }).execute(ctx)).toEqual(READY_DISK);
    expect(create).toHaveBeenCalledWith('job-1', { signal: ctx.signal, workId: 'work-1' });
    expect(prepareScratch).toHaveBeenCalledWith({ deviceId: 'dev-1', allowlist: PAYLOAD.scratch_allowlist });
  });

  it.each([
    ['no usable GPUs', { check_gpus: NO_GPUS }, 'No usable NVIDIA GPUs'],
    ['Confidential Compute enabled', { check_gpus: GPUS_PRESENT, check_cc_mode: CC_ON }, 'Confidential Compute enabled'],
  ])('skips without formatting a disk when the device has %s', async (_name, stepResults, reason) => {
    const create = vi.fn();

    expect(await new PrepareScratchStep({ create }).execute(context(stepResults))).toEqual({ skipped: true, reason });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('RunGpuvalStep', () => {
  function runStep() {
    const run = vi.fn().mockResolvedValue({ error: 'stubbed' });
    const create = vi.fn().mockResolvedValue({ run });
    return { step: new RunGpuvalStep({ create }), run, create };
  }

  it('runs gpuval with the payload settings once the scratch disk is prepared', async () => {
    const { step, run, create } = runStep();
    const ctx = context({ check_gpus: GPUS_PRESENT, check_cc_mode: CC_OFF, prepare_scratch: READY_DISK });

    await step.execute(ctx);

    expect(create).toHaveBeenCalledWith('job-1', { signal: ctx.signal, workId: 'work-1' });
    expect(run).toHaveBeenCalledWith({
      deviceId: 'dev-1',
      testRunId: 'run-1',
      profile: 'standard',
      tests: ['health', 'burnin'],
      expectGpus: 8,
      imagePrefix: 'p/',
      runnerTag: 'v1.0.0',
    });
  });

  it.each([
    ['no usable GPUs', { check_gpus: NO_GPUS }, 'No usable NVIDIA GPUs'],
    ['Confidential Compute enabled', { check_gpus: GPUS_PRESENT, check_cc_mode: CC_ON }, 'Confidential Compute enabled'],
  ])('skips when the device has %s', async (_name, stepResults, reason) => {
    const { step, run } = runStep();

    expect(await step.execute(context(stepResults))).toEqual({ skipped: true, reason });
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['left no result', undefined, 'scratch disk: not prepared'],
    ['reported an error', { error: 'mkfs failed' }, 'scratch disk: mkfs failed'],
    ['reported a non-string error', { error: 42 }, 'scratch disk: the agent reported an error'],
    ['returned an unexpected result', { device: 'nvme1n1' }, 'scratch disk: the agent returned an unexpected result'],
  ])('fails without running gpuval when the scratch step %s', async (_name, scratch, error) => {
    const { step, run } = runStep();
    const stepResults = { check_gpus: GPUS_PRESENT, check_cc_mode: CC_OFF, prepare_scratch: scratch };

    expect(await step.execute(context(stepResults))).toEqual({ error });
    expect(run).not.toHaveBeenCalled();
  });

  it('throws on a payload the schema rejects', async () => {
    const { step } = runStep();
    const stepResults = { check_gpus: GPUS_PRESENT, check_cc_mode: CC_OFF, prepare_scratch: READY_DISK };

    await expect(step.execute(context(stepResults, { ...PAYLOAD, profile: 'soak' }))).rejects.toThrow();
  });
});

describe('ReportGpuvalStep', () => {
  it('reports the run result against the test run with the GPU check', async () => {
    const report = vi.fn().mockResolvedValue({ reported: true });
    const runResult = { error: 'stubbed' };

    await new ReportGpuvalStep({ create: async () => ({ report }) }).execute(
      context({ check_gpus: GPUS_PRESENT, run_gpuval: runResult }),
    );

    expect(report).toHaveBeenCalledWith({
      planId: 'plan-1',
      deviceId: 'dev-1',
      testRunId: 'run-1',
      runResult,
      gpuCheck: GPUS_PRESENT,
    });
  });

  it('reports an empty run result and no GPU check when the earlier steps left none', async () => {
    const report = vi.fn().mockResolvedValue({ reported: true });

    await new ReportGpuvalStep({ create: async () => ({ report }) }).execute(context({}));

    expect(report).toHaveBeenCalledWith(expect.objectContaining({ runResult: {}, gpuCheck: null }));
  });
});
