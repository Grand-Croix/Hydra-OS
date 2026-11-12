import { isRecord } from '@repo/utils';

import type { SagaContext } from '../../saga-framework/saga.types';

export function skipReason(ctx: SagaContext): string | null {
  const gpuResult = ctx.stepResults.check_gpus;
  if (isRecord(gpuResult) && gpuResult.skip_benchmarks) return 'No usable NVIDIA GPUs';
  const ccResult = ctx.stepResults.check_cc_mode;
  if (isRecord(ccResult) && ccResult.cc_enabled === true) return 'Confidential Compute enabled';
  return null;
}
