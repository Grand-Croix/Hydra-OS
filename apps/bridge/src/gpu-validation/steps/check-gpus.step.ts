import { Injectable } from '@nestjs/common';
import type { SagaContext } from '../../saga-framework/saga.types';
import type { SagaServiceOptions } from '../gpu-validation-service-factory';

interface GpuValidationServiceLike {
  checkGpus(deviceId: string): Promise<Record<string, unknown> | null>;
}

interface GpuValidationServiceFactoryLike {
  create(jobId: string, options?: SagaServiceOptions): Promise<GpuValidationServiceLike>;
}

@Injectable()
export class CheckGpusStep {
  constructor(private readonly factory: GpuValidationServiceFactoryLike) {}

  async execute(ctx: SagaContext): Promise<Record<string, unknown> | null> {
    const service = await this.factory.create(ctx.jobId, { signal: ctx.signal, workId: ctx.workId });
    return service.checkGpus(String(ctx.deviceId));
  }
}
