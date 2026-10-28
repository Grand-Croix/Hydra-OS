import { describe, expect, it, vi } from 'vitest';

import type {
  BenchmarkDispatchFn,
  BenchmarkResultProducer,
  BenchmarkServiceLogger,
} from '../../benchmarks/benchmark.service';
import { InferenceBenchmarkService } from '../inference-benchmark.service';

function makeService() {
  const enqueueResult = vi.fn<BenchmarkResultProducer['enqueueResult']>().mockResolvedValue(true);
  const dispatch = vi.fn<BenchmarkDispatchFn>().mockResolvedValue({ summaries: {}, failed_suites: [] });
  const logger: BenchmarkServiceLogger = {
    info: vi.fn().mockResolvedValue(undefined),
    warning: vi.fn().mockResolvedValue(undefined),
  };
  const service = new InferenceBenchmarkService('job-1', dispatch, { enqueueResult }, logger);
  return { service, enqueueResult, dispatch, logger };
}

const llmSummary = {
  suite: 'llm',
  model: 'Qwen/Qwen3.8-27B',
  verdict: 'OK',
  workloads: { max_throughput: { metrics: { completed: 1000 } } },
};
const testRunIds = { llm: 'run-llm', image: 'run-image' };

describe('InferenceBenchmarkService.run', () => {
  it('dispatches the suites with the image prefix and a timeout that scales with the suite count', async () => {
    const { service, dispatch } = makeService();
    dispatch.mockResolvedValue({ summaries: { llm: llmSummary }, failed_suites: ['image'] });
    const out = await service.run({
      deviceId: 'dev-1',
      suites: ['llm', 'image'],
      imagePrefix: 'brokkr.lan:5000/b/',
      runnerTag: 'latest',
    });
    expect(dispatch).toHaveBeenCalledWith(
      'dev-1',
      'benchmark.runInferenceBenchmarks',
      { suites: ['llm', 'image'], image_prefix: 'brokkr.lan:5000/b/', runner_tag: 'latest' },
      { jobId: 'job-1', timeoutS: 2 * 6 * 3600 },
    );
    expect(out).toEqual({ summaries: { llm: llmSummary }, failed_suites: ['image'] });
  });

  it('reports every suite as failed instead of throwing when the dispatch fails, so the report step still runs', async () => {
    const { service, dispatch, logger } = makeService();
    dispatch.mockRejectedValue(new Error('agent disconnected'));
    const out = await service.run({
      deviceId: 'dev-1',
      suites: ['llm', 'image'],
      imagePrefix: 'p/',
      runnerTag: 'latest',
    });
    expect(out).toEqual({ summaries: {}, failed_suites: ['llm', 'image'], error: 'agent disconnected' });
    expect(logger.warning).toHaveBeenCalledOnce();
  });
});

describe('InferenceBenchmarkService.report', () => {
  it('enqueues one benchmarks result per suite, passing on an OK verdict and carrying the summary as data', async () => {
    const { service, enqueueResult } = makeService();
    const gpuCheck = { gpu_count: 8, gpus: ['NVIDIA A100'], skip_benchmarks: false };
    const out = await service.report({
      planId: 'plan-1',
      deviceId: 'dev-1',
      testRunIds,
      suites: ['llm', 'image'],
      runResult: { summaries: { llm: llmSummary }, failed_suites: ['image'] },
      gpuCheck,
    });
    expect(enqueueResult).toHaveBeenCalledTimes(2);
    const llm = enqueueResult.mock.calls.find((c) => c[0].stepName === 'inference_llm_result')?.[0];
    expect(llm).toMatchObject({
      planId: 'plan-1',
      eventType: 'stage_changed',
      actionType: 'benchmarks',
      result: { test_type: 'Inference', test_run_id: 'run-llm', test_passed: true },
    });
    expect(llm?.result.data).toMatchObject({ ...llmSummary, gpu_check: gpuCheck, deviceId: 'dev-1', jobId: 'run-llm' });
    const image = enqueueResult.mock.calls.find((c) => c[0].stepName === 'inference_image_result')?.[0];
    expect(image?.result).toMatchObject({ test_run_id: 'run-image', test_passed: false });
    expect(image?.result.data).toMatchObject({
      suite: 'image',
      failed: true,
      reason: 'run.py did not produce a summary',
    });
    expect(out).toEqual({ reported: true, suites_reported: 2, skipped: false });
  });

  it('marks a FAILED verdict as not passed', async () => {
    const { service, enqueueResult } = makeService();
    await service.report({
      planId: 'plan-1',
      deviceId: 'dev-1',
      testRunIds,
      suites: ['llm'],
      runResult: { summaries: { llm: { ...llmSummary, verdict: 'FAILED' } }, failed_suites: [] },
      gpuCheck: null,
    });
    expect(enqueueResult.mock.calls[0]?.[0].result.test_passed).toBe(false);
  });

  it('reports a skipped run against every test run with the skip reason', async () => {
    const { service, enqueueResult } = makeService();
    const out = await service.report({
      planId: 'plan-1',
      deviceId: 'dev-1',
      testRunIds,
      suites: ['llm', 'image'],
      runResult: { skipped: true, reason: 'No usable NVIDIA GPUs' },
      gpuCheck: { gpu_count: 0, gpus: [], skip_benchmarks: true },
    });
    expect(enqueueResult).toHaveBeenCalledTimes(2);
    for (const call of enqueueResult.mock.calls) {
      expect(call[0].result.test_passed).toBe(false);
      expect(call[0].result.data).toMatchObject({ skipped: true, reason: 'No usable NVIDIA GPUs' });
    }
    expect(out).toMatchObject({ skipped: true, suites_reported: 2 });
  });

  it('skips suites without a test run id instead of enqueueing an orphan result', async () => {
    const { service, enqueueResult, logger } = makeService();
    await service.report({
      planId: 'plan-1',
      deviceId: 'dev-1',
      testRunIds: { llm: 'run-llm' },
      suites: ['llm', 'stt'],
      runResult: { summaries: { llm: llmSummary }, failed_suites: ['stt'] },
      gpuCheck: null,
    });
    expect(enqueueResult).toHaveBeenCalledOnce();
    expect(logger.warning).toHaveBeenCalledOnce();
  });

  it('carries the dispatch error as the failure reason for every suite', async () => {
    const { service, enqueueResult } = makeService();
    await service.report({
      planId: 'plan-1',
      deviceId: 'dev-1',
      testRunIds,
      suites: ['llm', 'image'],
      runResult: { summaries: {}, failed_suites: ['llm', 'image'], error: 'agent disconnected' },
      gpuCheck: null,
    });
    expect(enqueueResult).toHaveBeenCalledTimes(2);
    for (const call of enqueueResult.mock.calls) {
      expect(call[0].result.data).toMatchObject({ failed: true, reason: 'agent disconnected' });
    }
  });
});
