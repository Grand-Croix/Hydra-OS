import { Injectable } from '@nestjs/common';

import { waitForBrokkrLiveOrThrow } from '../../brokkr-live/brokkr-live-wait';
import type { LiveCauseDiagnosticFactoryLike } from '../../brokkr-live/live-cause.diagnostic';
import type { BrokkrLiveReadinessServiceFactoryLike } from '../../oob/steps/power-management-service.types';
import { skipIfBrokkrLiveReady, type SkipResult } from '../../saga-framework/brokkr-live-skip';
import type { PlanReader } from '../../saga-framework/plan-manager-holder';
import type { SagaContext } from '../../saga-framework/saga.types';

interface LoggerLike {
  info(message: string, context?: { jobId?: string }): Promise<void>;
  warning(message: string, context?: { jobId?: string }): Promise<void>;
}

type WaitResult = { os_ready: true };
type StepResult = SkipResult | WaitResult;

@Injectable()
export class WaitForBrokkrLiveStep {
  constructor(
    private readonly factory: BrokkrLiveReadinessServiceFactoryLike,
    private readonly logger: LoggerLike,
    private readonly causes: LiveCauseDiagnosticFactoryLike,
    private readonly plans: () => PlanReader | null,
  ) {}

  async execute(ctx: SagaContext): Promise<StepResult> {
    const skip = skipIfBrokkrLiveReady(ctx);
    if (skip !== null) return skip;

    const jobId = ctx.jobId;
    await this.logger.info('Waiting for Brokkr Live OS', { jobId });

    await waitForBrokkrLiveOrThrow(this.factory, this.causes, this.plans, this.logger, ctx);

    await this.logger.info('Brokkr Live OS ready', { jobId });
    return { os_ready: true };
  }
}
