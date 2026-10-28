import type { SagaContext, SagaDef, SagaStepExecutor } from '../saga-framework/saga.types';

export interface InferenceBenchmarksSagaStepServices {
  checkGpus: SagaStepExecutor;
  runInferenceBenchmarks: SagaStepExecutor;
  reportInferenceResults: SagaStepExecutor;
}

export function buildInferenceBenchmarksSaga(steps: InferenceBenchmarksSagaStepServices): SagaDef {
  return {
    name: 'inference_benchmarks',
    steps: [
      {
        name: 'check_gpus',
        operation: 'Check the device has NVIDIA GPUs',
        execute: (ctx: SagaContext) => steps.checkGpus.execute(ctx),
      },
      {
        name: 'run_inference_benchmarks',
        operation: 'Run the inference benchmark suites',
        execute: (ctx: SagaContext) => steps.runInferenceBenchmarks.execute(ctx),
      },
      {
        name: 'report_inference_results',
        operation: 'Report suite summaries to hub',
        execute: (ctx: SagaContext) => steps.reportInferenceResults.execute(ctx),
      },
    ],
  };
}
