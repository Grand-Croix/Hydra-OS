import { describe, expect, it } from 'vitest';

import { stubSagaStep } from '../../saga-framework/__test__/stub-saga-steps';
import { buildInferenceBenchmarksSaga } from '../inference-benchmarks.workflow';

const SAGA = buildInferenceBenchmarksSaga({
  checkGpus: stubSagaStep,
  runInferenceBenchmarks: stubSagaStep,
  reportInferenceResults: stubSagaStep,
});

describe('INFERENCE_BENCHMARKS_SAGA', () => {
  it('is named inference_benchmarks', () => {
    expect(SAGA.name).toBe('inference_benchmarks');
  });

  it('checks GPUs, runs the suites, then reports', () => {
    expect(SAGA.steps.map((s) => s.name)).toEqual([
      'check_gpus',
      'run_inference_benchmarks',
      'report_inference_results',
    ]);
  });

  it('never retries: a suite run is hours long and its results are reported as they are', () => {
    for (const step of SAGA.steps) {
      expect(step.recovery).toBeUndefined();
      expect(step.maxAttempts).toBeUndefined();
      expect(typeof step.execute).toBe('function');
    }
  });
});
