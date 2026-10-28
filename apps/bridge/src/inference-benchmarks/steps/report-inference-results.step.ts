import { Injectable } from '@nestjs/common';

import type { SagaContext } from '../../saga-framework/saga.types';

interface InferenceServiceLike {
  report(args: {
    planId: string;
    deviceId: unknown;
    testRunIds: Record<string, string>;
    suites: string[];
    runResult: Record<string, unknown>;
    gpuCheck: Record<string, unknown> | null;
  }): Promise<Record<string, unknown>>;
}

interface InferenceServiceFactoryLike {
  create(jobId: string): Promise<InferenceServiceLike>;
}

@Injectable()
export class ReportInferenceResultsStep {
  constructor(private readonly factory: InferenceServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const payload = ctx.payload;
    const service = await this.factory.create(ctx.jobId);
    return service.report({
      planId: ctx.planId,
      deviceId: ctx.deviceId,
      testRunIds: (payload.test_run_ids as Record<string, string> | undefined) ?? {},
      suites: (payload.suites as string[] | undefined) ?? [],
      runResult: (ctx.stepResults.run_inference_benchmarks as Record<string, unknown> | undefined) ?? {},
      gpuCheck: (ctx.stepResults.check_gpus as Record<string, unknown> | undefined) ?? null,
    });
  }
}
