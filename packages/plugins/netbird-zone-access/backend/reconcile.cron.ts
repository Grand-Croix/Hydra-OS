import { PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { getErrorMessage } from '@repo/utils';

import { JitGrantService } from './jit-grant.service';
import { TopologyReconcilerService } from './netbird-topology-reconciler.service';

interface CronLock {
  key: string;
  ttlSeconds: number;
}

// a key is never released, so a replica whose timer fires late cannot repeat the tick;
// each ttl is below its interval, also on a 23-hour daylight-saving day
const RECONCILE_ALL_LOCK: CronLock = { key: 'cron-lock:netbird-reconcile-all', ttlSeconds: 22 * 60 * 60 };
const GRANT_CLEANUP_LOCK: CronLock = { key: 'cron-lock:netbird-grant-cleanup', ttlSeconds: 9 * 60 };

interface AllZonesReconciler {
  reconcileAll(): Promise<unknown>;
}

interface ExpiredGrantCleaner {
  cleanup(): Promise<void>;
}

@Injectable()
export class ReconcileCron {
  private readonly logger = new Logger(ReconcileCron.name);

  constructor(
    @Inject(TopologyReconcilerService) private readonly reconciler: AllZonesReconciler,
    @Inject(JitGrantService) private readonly jitGrant: ExpiredGrantCleaner,
    @Inject(PLUGIN_REDIS_CLIENT) private readonly redis: PluginRedisClient,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { name: 'netbird-reconcile-all' })
  async reconcileAll(): Promise<void> {
    await this.runOncePerTick(RECONCILE_ALL_LOCK, 'NetBird reconcile-all', () => this.reconciler.reconcileAll());
  }

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'netbird-grant-cleanup' })
  async cleanupGrants(): Promise<void> {
    await this.runOncePerTick(GRANT_CLEANUP_LOCK, 'NetBird grant cleanup', () => this.jitGrant.cleanup());
  }

  private async runOncePerTick(lock: CronLock, label: string, run: () => Promise<unknown>): Promise<void> {
    try {
      if (!(await this.redis.setIfAbsent(lock.key, '1', lock.ttlSeconds))) return;
      await run();
    } catch (error) {
      this.logger.error(`${label} failed: ${getErrorMessage(error)}`);
    }
  }
}
