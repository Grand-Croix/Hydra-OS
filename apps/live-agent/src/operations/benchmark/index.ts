import { registerCcModeChecker } from './cc-mode';
import { registerCheckGpus } from './check-gpus';
import { registerRunBenchmarks } from './run-benchmarks';
import { registerRunInferenceBenchmarks } from './run-inference-benchmarks';

export function registerBenchmarkOperations(): void {
  registerCcModeChecker();
  registerCheckGpus();
  registerRunBenchmarks();
  registerRunInferenceBenchmarks();
}
