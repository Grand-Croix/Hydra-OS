import { Injectable } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-utils';

import type { SagaContext } from '../../saga-framework/saga.types';

export { HYDRAOS_LIVE_CHECK_OPERATION, HYDRAOS_LIVE_CHECK_STEP } from '@repo/utils';

interface HydraOsLiveServiceLike {
  testDeviceConnectivity(deviceId: string): Promise<{ connected: boolean }>;
}

interface HydraOsLiveServiceFactoryLike {
  create(jobId: string): Promise<HydraOsLiveServiceLike>;
}

interface LoggerLike {
  info(message: string, context?: { jobId?: string }): Promise<void>;
  warning(message: string, context?: { jobId?: string }): Promise<void>;
}

@Injectable()
export class HydraOsLiveCheckStep {
  constructor(
    private readonly factory: HydraOsLiveServiceFactoryLike,
    private readonly logger: LoggerLike,
  ) {}

  async execute(ctx: SagaContext): Promise<{ ready: boolean }> {
    const deviceId = String(ctx.deviceId);
    const { jobId } = ctx;

    let connectivity: { connected: boolean };
    try {
      const service = await this.factory.create(jobId);
      connectivity = await service.testDeviceConnectivity(deviceId);
    } catch (error) {
      await this.logger.warning(
        `Hydra OS Live readiness probe failed for device ${deviceId}: ${getErrorMessage(error)}`,
        { jobId },
      );
      return { ready: false };
    }

    if (connectivity.connected) {
      await this.logger.info(`Hydra OS Live running on device ${deviceId}`, { jobId });
      return { ready: true };
    }

    await this.logger.warning(`Hydra OS Live not ready: agent unreachable on device ${deviceId}`, { jobId });
    return { ready: false };
  }
}
