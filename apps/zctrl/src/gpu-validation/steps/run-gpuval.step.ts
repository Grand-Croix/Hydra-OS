import { Injectable } from '@nestjs/common';
import { isRecord } from '@repo/utils';
import { operations, type GpuvalProfile } from '@repo/zctrl-agent-protocol';

import type { SagaContext } from '../../saga-framework/saga.types';
import type { SagaServiceOptions } from '../gpu-validation-service-factory';
import { gpuValidationSagaPayloadSchema } from '../gpu-validation.schema';
import { skipReason } from './skip-reason';

interface GpuValidationServiceLike {
  run(args: {
    deviceId: string;
    testRunId: string;
    profile: GpuvalProfile;
    tests?: string[] | undefined;
    expectGpus?: number | undefined;
    imagePrefix: string;
    runnerTag: string;
  }): Promise<Record<string, unknown>>;
}

interface GpuValidationServiceFactoryLike {
  create(jobId: string, options?: SagaServiceOptions): Promise<GpuValidationServiceLike>;
}

// Only a valid prepareScratch output counts as prepared; anything else would run gpuval on the RAM disk.
function scratchFailure(scratch: unknown): string | null {
  if (!isRecord(scratch)) return 'not prepared';
  if (Object.hasOwn(scratch, 'error')) {
    return typeof scratch.error === 'string' ? scratch.error : 'the agent reported an error';
  }
  // Read per call so a stale protocol dist fails this step, not the zone controller's startup.
  const prepared = operations['storage.prepareScratch'].output.safeParse(scratch).success;
  return prepared ? null : 'the agent returned an unexpected result';
}

@Injectable()
export class RunGpuvalStep {
  constructor(private readonly factory: GpuValidationServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const reason = skipReason(ctx);
    if (reason !== null) return { skipped: true, reason };
    const payload = gpuValidationSagaPayloadSchema.parse(ctx.payload);
    const scratchError = scratchFailure(ctx.stepResults.prepare_scratch);
    if (scratchError !== null) return { error: `scratch disk: ${scratchError}` };
    const service = await this.factory.create(ctx.jobId, { signal: ctx.signal, workId: ctx.workId });
    return service.run({
      deviceId: String(ctx.deviceId),
      testRunId: payload.test_run_id,
      profile: payload.profile,
      tests: payload.tests,
      expectGpus: payload.expect_gpus,
      imagePrefix: payload.image_prefix,
      runnerTag: payload.runner_tag,
    });
  }
}
