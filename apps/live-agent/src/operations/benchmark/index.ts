import { registerCcModeChecker } from './cc-mode';
import { registerCheckGpus } from './check-gpus';
import { registerRunGpuval } from './run-gpuval';

export function registerBenchmarkOperations(): void {
  registerCcModeChecker();
  registerCheckGpus();
  registerRunGpuval();
}
