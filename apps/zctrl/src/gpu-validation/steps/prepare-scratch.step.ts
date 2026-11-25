import { Injectable } from '@nestjs/common';

import type { SagaContext } from '../../saga-framework/saga.types';
import type { SagaServiceOptions } from '../gpu-validation-service-factory';
import { gpuValidationSagaPayloadSchema, type ScratchDiskId } from '../gpu-validation.schema';
import { skipReason } from './skip-reason';

interface ScratchServiceLike {
  prepareScratch(args: { deviceId: string; allowlist: ScratchDiskId[] }): Promise<Record<string, unknown>>;
}

interface ScratchServiceFactoryLike {
  create(jobId: string, options?: SagaServiceOptions): Promise<ScratchServiceLike>;
}

@Injectable()
export class PrepareScratchStep {
  constructor(private readonly factory: ScratchServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const reason = skipReason(ctx);
    if (reason !== null) return { skipped: true, reason };
    const allowlist = gpuValidationSagaPayloadSchema.shape.scratch_allowlist.parse(ctx.payload.scratch_allowlist);
    const service = await this.factory.create(ctx.jobId, { signal: ctx.signal, workId: ctx.workId });
    return service.prepareScratch({ deviceId: String(ctx.deviceId), allowlist });
  }
}
