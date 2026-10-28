import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { getErrorMessage } from '@repo/utils';

import { JitGrantService } from './jit-grant.service';
import { TopologyReconcilerService } from './netbird-topology-reconciler.service';

@Injectable()
export class ReconcileCron {
  private readonly logger = new Logger(ReconcileCron.name);

  constructor(
    private readonly reconciler: TopologyReconcilerService,
    private readonly jitGrant: JitGrantService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { name: 'netbird-reconcile-all' })
  async reconcileAll(): Promise<void> {
    try {
      await this.reconciler.reconcileAll();
    } catch (error) {
      this.logger.error(`NetBird reconcile-all failed: ${getErrorMessage(error)}`);
    }
  }

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'netbird-grant-cleanup' })
  async cleanupGrants(): Promise<void> {
    try {
      await this.jitGrant.cleanup();
    } catch (error) {
      this.logger.error(`NetBird grant cleanup failed: ${getErrorMessage(error)}`);
    }
  }
}
