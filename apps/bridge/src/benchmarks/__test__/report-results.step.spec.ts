import { describe, expect, it, vi } from 'vitest';

import type { SagaContext } from '../../saga-framework/saga.types';
import { ReportResultsStep } from '../steps/report-results.step';

function makeContext(stepResults: Record<string, unknown>): SagaContext {
  return {
    planId: 'plan-1',
    stepName: 'report_results',
    deviceId: 'dev-1',
    payload: { device_id: 'dev-1', gpu_burn_job_id: 'burn-job', nccl_job_id: 'nccl-job', benchmark_type: 'all' },
    jobId: 'job-1',
    attempt: 1,
    metadata: {},
    stepResults,
  };
}

function makeStep() {
  const reportResults = vi.fn().mockResolvedValue({ reported: true });
  const create = vi.fn().mockResolvedValue({ reportResults });
  return { step: new ReportResultsStep({ create }), reportResults };
}

describe('ReportResultsStep', () => {
  it('reports a skipped run instead of short-circuiting, so the hub can close the test runs', async () => {
    const { step, reportResults } = makeStep();
    const gpuCheck = { gpu_count: 0, gpus: [], skip_benchmarks: true };
    await step.execute(
      makeContext({ check_gpus: gpuCheck, run_benchmarks: { skipped: true, reason: 'No usable NVIDIA GPUs' } }),
    );
    expect(reportResults).toHaveBeenCalledWith({
      planId: 'plan-1',
      deviceId: 'dev-1',
      benchmarkResult: { skipped: true, reason: 'No usable NVIDIA GPUs' },
      ncclJobId: 'nccl-job',
      gpuBurnJobId: 'burn-job',
      gpuCheck,
    });
  });

  it('passes the GPU check along with completed results', async () => {
    const { step, reportResults } = makeStep();
    const gpuCheck = { gpu_count: 8, gpus: ['NVIDIA A100'], skip_benchmarks: false };
    const benchmarkResult = { gpu_burn_passed: true, nccl_passed: true, gpu_benchmarks: {} };
    await step.execute(makeContext({ check_gpus: gpuCheck, run_benchmarks: benchmarkResult }));
    expect(reportResults).toHaveBeenCalledWith(expect.objectContaining({ benchmarkResult, gpuCheck }));
  });

  it('sends a null GPU check when the check step did not run', async () => {
    const { step, reportResults } = makeStep();
    await step.execute(makeContext({ run_benchmarks: { gpu_burn_passed: true } }));
    expect(reportResults).toHaveBeenCalledWith(expect.objectContaining({ gpuCheck: null }));
  });
});
