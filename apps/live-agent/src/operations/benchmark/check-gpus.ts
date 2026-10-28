import { registerOperation } from '../../dispatch/registry';
import { detectGpus } from './gpu-probe';

export interface CheckGpusResult {
  gpu_count: number;
  gpus: string[];
  skip_benchmarks: boolean;
  gpu_check_error?: string;
}

export async function checkGpus(): Promise<CheckGpusResult> {
  const probe = await detectGpus();
  const result: CheckGpusResult = {
    gpu_count: probe.count,
    gpus: probe.names,
    skip_benchmarks: probe.count === 0 || probe.error !== undefined,
  };
  if (probe.error !== undefined) {
    result.gpu_check_error = probe.error;
  }
  return result;
}

export function registerCheckGpus(): void {
  registerOperation('benchmark.checkGpus', async () => checkGpus());
}
