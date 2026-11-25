import { Injectable } from '@nestjs/common';

import type { SagaContext } from '../../saga-framework/saga.types';
import type { SagaServiceOptions } from '../gpu-validation-service-factory';
import { skipReason } from './skip-reason';

interface GpuValidationServiceLike {
  checkCcMode(deviceId: string): Promise<Record<string, unknown> | null>;
}

interface GpuValidationServiceFactoryLike {
  create(jobId: string, options?: SagaServiceOptions): Promise<GpuValidationServiceLike>;
}

@Injectable()
export class CheckCcModeStep {
  constructor(private readonly factory: GpuValidationServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const reason = skipReason(ctx);
    if (reason !== null) return { skipped: true, reason };
    const service = await this.factory.create(ctx.jobId, { signal: ctx.signal, workId: ctx.workId });
    return service.checkCcMode(String(ctx.deviceId));
  }
}
