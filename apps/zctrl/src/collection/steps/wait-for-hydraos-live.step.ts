import { Injectable } from '@nestjs/common';

import { waitForHydraOsLiveOrThrow } from '../../hydraos-live/hydraos-live-wait';
import type { LiveCauseDiagnosticFactoryLike } from '../../hydraos-live/live-cause.diagnostic';
import type { HydraOsLiveReadinessServiceFactoryLike } from '../../oob/steps/power-management-service.types';
import { skipIfHydraOsLiveReady, type SkipResult } from '../../saga-framework/hydraos-live-skip';
import type { PlanReader } from '../../saga-framework/plan-manager-holder';
import type { SagaContext } from '../../saga-framework/saga.types';

export { HYDRAOS_LIVE_WAIT_OPERATION, HYDRAOS_LIVE_WAIT_STEP } from '@repo/utils';

interface LoggerLike {
  info(message: string, context?: { jobId?: string }): Promise<void>;
  warning(message: string, context?: { jobId?: string }): Promise<void>;
}

type WaitResult = { os_ready: true };
type StepResult = SkipResult | WaitResult;

@Injectable()
export class WaitForHydraOsLiveStep {
  constructor(
    private readonly factory: HydraOsLiveReadinessServiceFactoryLike,
    private readonly logger: LoggerLike,
    private readonly causes: LiveCauseDiagnosticFactoryLike,
    private readonly plans: () => PlanReader | null,
  ) {}

  async execute(ctx: SagaContext): Promise<StepResult> {
    const skip = skipIfHydraOsLiveReady(ctx);
    if (skip !== null) return skip;

    const jobId = ctx.jobId;
    await this.logger.info('Waiting for Hydra OS Live', { jobId });

    await waitForHydraOsLiveOrThrow(this.factory, this.causes, this.plans, this.logger, ctx);

    await this.logger.info('Hydra OS Live ready', { jobId });
    return { os_ready: true };
  }
}
