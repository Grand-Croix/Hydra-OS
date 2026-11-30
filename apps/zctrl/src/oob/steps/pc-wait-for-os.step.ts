import { Injectable } from '@nestjs/common';

import { waitForHydraOsLiveOrThrow } from '../../hydraos-live/hydraos-live-wait';
import type { LiveCauseDiagnosticFactoryLike } from '../../hydraos-live/live-cause.diagnostic';
import type { PlanReader } from '../../saga-framework/plan-manager-holder';
import type { SagaContext } from '../../saga-framework/saga.types';

import type { HydraOsLiveReadinessServiceFactoryLike, StepLoggerLike } from './power-management-service.types';

type SkipResult = { skipped: true; reason: string };
type ReadyResult = { os_ready: true };

@Injectable()
export class PcWaitForOsStep {
  constructor(
    private readonly factory: HydraOsLiveReadinessServiceFactoryLike,
    private readonly logger: StepLoggerLike,
    private readonly causes: LiveCauseDiagnosticFactoryLike,
    private readonly plans: () => PlanReader | null,
  ) {}

  async execute(ctx: SagaContext): Promise<SkipResult | ReadyResult> {
    const bootTarget = ctx.payload['boot_target'] ?? 'os';
    if (bootTarget !== 'brokkr_live') {
      const display = String(bootTarget);
      await this.logger.info(`Skipping OS wait (boot_target=${display})`, { jobId: ctx.jobId });
      return { skipped: true, reason: `boot_target is ${display}` };
    }

    const jobId = ctx.jobId;
    await this.logger.info('Waiting for Hydra OS Live', { jobId });

    await waitForHydraOsLiveOrThrow(this.factory, this.causes, this.plans, this.logger, ctx);

    await this.logger.info('Hydra OS Live ready', { jobId });
    return { os_ready: true };
  }
}
