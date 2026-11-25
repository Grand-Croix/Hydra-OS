import { PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { getErrorMessage } from '@repo/utils';

import type { ReconcileAllResult } from '../schemas';

import { JitGrantService } from './jit-grant.service';
import { ReconcileAllRunner } from './reconcile-all.runner';

export const RECONCILE_ALL_CRON = '17 2 * * *';
export const RECONCILE_ALL_TIME_ZONE = 'UTC';

interface CronLock {
  key: string;
  ttlSeconds: number;
}

// a key is never released, so a replica whose timer fires late cannot repeat the tick;
// each ttl is below its interval, also on a 23-hour daylight-saving day
const RECONCILE_ALL_LOCK: CronLock = { key: 'cron-lock:netbird-reconcile-all', ttlSeconds: 22 * 60 * 60 };
const GRANT_CLEANUP_LOCK: CronLock = { key: 'cron-lock:netbird-grant-cleanup', ttlSeconds: 9 * 60 };

interface ExclusiveAllZonesReconciler {
  runExclusive(): Promise<ReconcileAllResult | null>;
}

function summarize(result: ReconcileAllResult): string {
  const tornDown = result.results.filter((zone) => zone.tornDown).length;
  const counts = [
    `reconciled=${result.results.length - tornDown}`,
    `tornDown=${tornDown}`,
    `errors=${result.errors.length}`,
    `deferred=${result.deferredZoneIds.length}`,
    `stuck=${result.stuckZoneIds.length}`,
    `unknown=${result.unknownZoneIds.length}`,
  ];
  if (result.mode === 'plan') {
    counts.push(`plannedWrites=${result.results.reduce((sum, zone) => sum + (zone.plan?.length ?? 0), 0)}`);
  }
  return `NetBird reconcile (${result.mode}): ${counts.join(' ')}`;
}

interface ExpiredGrantCleaner {
  cleanup(): Promise<void>;
}

@Injectable()
export class ReconcileCron {
  private readonly logger = new Logger(ReconcileCron.name);

  constructor(
    @Inject(ReconcileAllRunner) private readonly reconcileAllRunner: ExclusiveAllZonesReconciler,
    @Inject(JitGrantService) private readonly jitGrant: ExpiredGrantCleaner,
    @Inject(PLUGIN_REDIS_CLIENT) private readonly redis: PluginRedisClient,
  ) {}

  @Cron(RECONCILE_ALL_CRON, { name: 'netbird-reconcile-all', timeZone: RECONCILE_ALL_TIME_ZONE })
  async reconcileAll(): Promise<void> {
    await this.runOncePerTick(RECONCILE_ALL_LOCK, 'NetBird reconcile-all', async () => {
      const result = await this.reconcileAllRunner.runExclusive();
      if (result === null) {
        this.logger.log('NetBird reconcile-all skipped: a reconcile of every zone is already running');
        return;
      }
      this.logger.log(summarize(result));
      for (const { zoneId, message } of result.errors) {
        this.logger.warn(`NetBird reconcile zone ${zoneId}: ${message}`);
      }
    });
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
