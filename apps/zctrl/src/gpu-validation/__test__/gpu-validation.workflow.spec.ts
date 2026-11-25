import { describe, expect, it } from 'vitest';

import { stubSagaStep } from '../../saga-framework/__test__/stub-saga-steps';
import { buildGpuValidationSaga } from '../gpu-validation.workflow';

const SAGA = buildGpuValidationSaga({
  checkGpus: stubSagaStep,
  checkCcMode: stubSagaStep,
  prepareScratch: stubSagaStep,
  runGpuval: stubSagaStep,
  reportGpuval: stubSagaStep,
});

describe('GPU_VALIDATION_SAGA', () => {
  it('is named gpu_validation', () => {
    expect(SAGA.name).toBe('gpu_validation');
  });

  it('checks GPUs and CC mode, prepares scratch, runs gpuval, then reports', () => {
    expect(SAGA.steps.map((s) => s.name)).toEqual([
      'check_gpus',
      'check_cc_mode',
      'prepare_scratch',
      'run_gpuval',
      'report_gpuval',
    ]);
  });

  it('never retries: a gpuval run is hours long and its report is stored as it is', () => {
    for (const step of SAGA.steps) {
      expect(step.recovery).toBeUndefined();
      expect(step.maxAttempts).toBeUndefined();
      expect(typeof step.execute).toBe('function');
    }
  });
});
