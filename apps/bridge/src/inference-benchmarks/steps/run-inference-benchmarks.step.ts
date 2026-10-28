import { Injectable } from '@nestjs/common';

import type { SagaContext } from '../../saga-framework/saga.types';

interface InferenceServiceLike {
  run(args: {
    deviceId: string;
    suites: string[];
    imagePrefix: string;
    runnerTag: string;
  }): Promise<Record<string, unknown>>;
}

interface InferenceServiceFactoryLike {
  create(jobId: string, options?: { signal?: AbortSignal; workId?: string }): Promise<InferenceServiceLike>;
}

@Injectable()
export class RunInferenceBenchmarksStep {
  constructor(private readonly factory: InferenceServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const gpuResult = (ctx.stepResults.check_gpus as Record<string, unknown> | undefined) ?? {};
    if (gpuResult.skip_benchmarks) {
      return { skipped: true, reason: 'No usable NVIDIA GPUs' };
    }
    const payload = ctx.payload;
    const service = await this.factory.create(ctx.jobId, { signal: ctx.signal, workId: ctx.workId });
    return service.run({
      deviceId: String(ctx.deviceId),
      suites: payload.suites as string[],
      imagePrefix: String(payload.image_prefix),
      runnerTag: String(payload.runner_tag),
    });
  }
}
