import { describe, expect, it, vi } from 'vitest';

import {
  BenchmarkService,
  type BenchmarkDispatchFn,
  type BenchmarkResultProducer,
  type BenchmarkServiceLogger,
} from '../benchmark.service';

function makeService() {
  const enqueueResult = vi.fn<BenchmarkResultProducer['enqueueResult']>().mockResolvedValue(true);
  const results: BenchmarkResultProducer = { enqueueResult };
  const dispatch = vi.fn<BenchmarkDispatchFn>().mockResolvedValue({});
  const logger: BenchmarkServiceLogger = {
    info: vi.fn().mockResolvedValue(undefined),
    warning: vi.fn().mockResolvedValue(undefined),
  };
  const service = new BenchmarkService('job-1', dispatch, results, logger);
  return { service, enqueueResult, dispatch, logger };
}

describe('BenchmarkService.checkGpus', () => {
  it('reports the GPUs found and lets the benchmarks run', async () => {
    const { service, dispatch, logger } = makeService();
    dispatch.mockResolvedValue({ gpu_count: 2, gpus: ['NVIDIA A100', 'NVIDIA A100'], skip_benchmarks: false });
    const result = await service.checkGpus('dev-1');
    expect(dispatch).toHaveBeenCalledWith('dev-1', 'benchmark.checkGpus', {}, { jobId: 'job-1', timeoutS: 120 });
    expect(result).toEqual({ gpu_count: 2, gpus: ['NVIDIA A100', 'NVIDIA A100'], skip_benchmarks: false });
    expect(logger.warning).not.toHaveBeenCalled();
  });

  it('skips the benchmarks when the agent reports no GPUs', async () => {
    const { service, dispatch, logger } = makeService();
    dispatch.mockResolvedValue({ gpu_count: 0, gpus: [], skip_benchmarks: true });
    const result = await service.checkGpus('dev-1');
    expect(result).toEqual({ gpu_count: 0, gpus: [], skip_benchmarks: true, gpu_check_error: undefined });
    expect(logger.warning).toHaveBeenCalledOnce();
  });

  it('passes the probe error through when the agent could not run nvidia-smi', async () => {
    const { service, dispatch } = makeService();
    dispatch.mockResolvedValue({
      gpu_count: 0,
      gpus: [],
      skip_benchmarks: true,
      gpu_check_error: 'nvidia-smi failed (exit=9)',
    });
    const result = await service.checkGpus('dev-1');
    expect(result.skip_benchmarks).toBe(true);
    expect(result.gpu_check_error).toBe('nvidia-smi failed (exit=9)');
  });

  it('skips the benchmarks when the dispatch itself fails, unlike the CC check', async () => {
    const { service, dispatch, logger } = makeService();
    dispatch.mockRejectedValue(new Error('agent not connected'));
    const result = await service.checkGpus('dev-1');
    expect(result).toEqual({ gpu_count: 0, gpus: [], skip_benchmarks: true, gpu_check_error: 'agent not connected' });
    expect(logger.warning).toHaveBeenCalledOnce();
  });
});

describe('BenchmarkService.reportResults — skipped runs and GPU check', () => {
  const gpuCheck = { gpu_count: 0, gpus: [], skip_benchmarks: true, gpu_check_error: 'nvidia-smi failed (exit=9)' };

  it('enqueues a failed, skipped result for every test run so the hub closes them', async () => {
    const { service, enqueueResult } = makeService();
    const out = await service.reportResults({
      planId: 'plan-1',
      deviceId: 7,
      benchmarkResult: { skipped: true, reason: 'No usable NVIDIA GPUs' },
      ncclJobId: 'nccl-job',
      gpuBurnJobId: 'burn-job',
      gpuCheck,
    });
    expect(enqueueResult).toHaveBeenCalledTimes(2);
    const gpuBurnCall = enqueueResult.mock.calls.find((c) => c[0].stepName === 'gpu_burn_result')?.[0];
    expect(gpuBurnCall).toMatchObject({
      planId: 'plan-1',
      deviceId: 7,
      eventType: 'stage_changed',
      actionType: 'benchmarks',
      result: {
        test_type: 'GpuBurnIn',
        test_run_id: 'burn-job',
        test_passed: false,
        data: { skipped: true, reason: 'No usable NVIDIA GPUs', gpu_check: gpuCheck, deviceId: '7', jobId: 'burn-job' },
      },
    });
    const ncclCall = enqueueResult.mock.calls.find((c) => c[0].stepName === 'nccl_result')?.[0];
    expect(ncclCall?.result).toMatchObject({
      test_type: 'NcclPerformance',
      test_run_id: 'nccl-job',
      test_passed: false,
    });
    expect(out).toEqual({
      reported: true,
      skipped: true,
      reason: 'No usable NVIDIA GPUs',
      gpu_burn_reported: true,
      nccl_reported: true,
    });
  });

  it('only reports the test runs the payload carries when skipping', async () => {
    const { service, enqueueResult } = makeService();
    const out = await service.reportResults({
      planId: 'plan-1',
      deviceId: 7,
      benchmarkResult: { skipped: true, reason: 'Confidential Compute enabled' },
      ncclJobId: null,
      gpuBurnJobId: 'burn-job',
    });
    expect(enqueueResult).toHaveBeenCalledOnce();
    expect(enqueueResult.mock.calls[0]?.[0].result.data).toMatchObject({
      reason: 'Confidential Compute enabled',
      gpu_check: null,
    });
    expect(out).toMatchObject({ skipped: true, gpu_burn_reported: true, nccl_reported: false });
  });

  it('attaches the GPU check to completed results when it is present', async () => {
    const { service, enqueueResult } = makeService();
    const found = { gpu_count: 8, gpus: ['NVIDIA A100'], skip_benchmarks: false };
    await service.reportResults({
      planId: 'plan-1',
      deviceId: 7,
      benchmarkResult: {
        gpu_burn_passed: true,
        nccl_passed: true,
        gpu_benchmarks: { gpu_burn: { score: 100 }, nccl: { bandwidth: 42 } },
      },
      ncclJobId: 'nccl-job',
      gpuBurnJobId: 'burn-job',
      gpuCheck: found,
    });
    expect(enqueueResult).toHaveBeenCalledTimes(2);
    for (const call of enqueueResult.mock.calls) {
      expect((call[0].result.data as Record<string, unknown>).gpu_check).toEqual(found);
    }
  });
});

describe('BenchmarkService.reportResults', () => {
  it('does not mutate the dispatch-response benchmark entries', async () => {
    const gpuBurnEntry = { score: 100 };
    const ncclEntry = { bandwidth: 42 };
    const benchmarkResult = {
      gpu_burn_passed: true,
      nccl_passed: true,
      gpu_benchmarks: { gpu_burn: gpuBurnEntry, nccl: ncclEntry },
    };

    const { service } = makeService();
    await service.reportResults({
      planId: 'plan-1',
      deviceId: 7,
      benchmarkResult,
      ncclJobId: 'nccl-job',
      gpuBurnJobId: 'burn-job',
    });

    expect(gpuBurnEntry).toEqual({ score: 100 });
    expect(ncclEntry).toEqual({ bandwidth: 42 });
    expect(gpuBurnEntry).not.toHaveProperty('deviceId');
    expect(gpuBurnEntry).not.toHaveProperty('jobId');
    expect(ncclEntry).not.toHaveProperty('deviceId');
    expect(ncclEntry).not.toHaveProperty('jobId');
  });

  it('enqueues freshly constructed data containing the original fields plus deviceId/jobId', async () => {
    const benchmarkResult = {
      gpu_burn_passed: true,
      nccl_passed: false,
      gpu_benchmarks: { gpu_burn: { score: 100 }, nccl: { bandwidth: 42 } },
    };

    const { service, enqueueResult } = makeService();
    await service.reportResults({
      planId: 'plan-1',
      deviceId: 7,
      benchmarkResult,
      ncclJobId: 'nccl-job',
      gpuBurnJobId: 'burn-job',
    });

    expect(enqueueResult).toHaveBeenCalledTimes(2);

    const gpuBurnCall = enqueueResult.mock.calls.find((c) => c[0].stepName === 'gpu_burn_result')?.[0];
    expect(gpuBurnCall?.result.data).toEqual({ score: 100, deviceId: '7', jobId: 'burn-job' });
    expect(gpuBurnCall?.result.data).not.toBe(benchmarkResult.gpu_benchmarks.gpu_burn);

    const ncclCall = enqueueResult.mock.calls.find((c) => c[0].stepName === 'nccl_result')?.[0];
    expect(ncclCall?.result.data).toEqual({ bandwidth: 42, deviceId: '7', jobId: 'nccl-job' });
    expect(ncclCall?.result.data).not.toBe(benchmarkResult.gpu_benchmarks.nccl);
  });

  it('throws an idiomatic TS error (no Python idiom) when an entry is not an object', async () => {
    const benchmarkResult = {
      gpu_burn_passed: true,
      gpu_benchmarks: { gpu_burn: 'not-an-object' },
    };

    const { service } = makeService();
    await expect(
      service.reportResults({
        planId: 'plan-1',
        deviceId: 7,
        benchmarkResult,
        ncclJobId: undefined,
        gpuBurnJobId: 'burn-job',
      }),
    ).rejects.toThrow(/Expected benchmark entry to be an object/);

    await expect(
      service.reportResults({
        planId: 'plan-1',
        deviceId: 7,
        benchmarkResult,
        ncclJobId: undefined,
        gpuBurnJobId: 'burn-job',
      }),
    ).rejects.not.toThrow(/does not support item assignment/);
  });

  it('reports the expected reported flags for the immediate consumer', async () => {
    const benchmarkResult = {
      gpu_burn_passed: true,
      nccl_passed: true,
      gpu_benchmarks: { gpu_burn: { score: 100 }, nccl: { bandwidth: 42 } },
    };

    const { service } = makeService();
    const out = await service.reportResults({
      planId: 'plan-1',
      deviceId: 7,
      benchmarkResult,
      ncclJobId: 'nccl-job',
      gpuBurnJobId: 'burn-job',
    });

    expect(out).toEqual({ reported: true, gpu_burn_reported: true, nccl_reported: true });
  });
});
