import { Injectable } from '@nestjs/common';
import { isRecord } from '@repo/utils';

import type { SagaContext } from '../../saga-framework/saga.types';
import { gpuValidationSagaPayloadSchema } from '../gpu-validation.schema';

interface GpuValidationServiceLike {
  report(args: {
    planId: string;
    deviceId: unknown;
    testRunId: string;
    runResult: Record<string, unknown>;
    gpuCheck: Record<string, unknown> | null;
  }): Promise<Record<string, unknown>>;
}

interface GpuValidationServiceFactoryLike {
  create(jobId: string): Promise<GpuValidationServiceLike>;
}

@Injectable()
export class ReportGpuvalStep {
  constructor(private readonly factory: GpuValidationServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const testRunId = gpuValidationSagaPayloadSchema.shape.test_run_id.parse(ctx.payload.test_run_id);
    const runResult = ctx.stepResults.run_gpuval;
    const gpuCheck = ctx.stepResults.check_gpus;
    const service = await this.factory.create(ctx.jobId);
    return service.report({
      planId: ctx.planId,
      deviceId: ctx.deviceId,
      testRunId,
      runResult: isRecord(runResult) ? runResult : {},
      gpuCheck: isRecord(gpuCheck) ? gpuCheck : null,
    });
  }
}
