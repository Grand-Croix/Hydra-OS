import { randomUUID } from 'node:crypto';

import { PLUGIN_REDIS_CLIENT, type PluginRedisClient } from '@hydrahost/plugin-sdk';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '@repo/utils';

import type { ReconcileAllResult } from '../schemas';

import { TopologyReconcilerService } from './netbird-topology-reconciler.service';

const RECONCILE_ALL_RUN_LOCK = { key: 'run-lock:netbird-reconcile-all', ttlSeconds: 60 * 60 };

interface AllZonesReconciler {
  reconcileAll(): Promise<ReconcileAllResult>;
}

@Injectable()
export class ReconcileAllRunner {
  private readonly logger = new Logger(ReconcileAllRunner.name);

  constructor(
    @Inject(TopologyReconcilerService) private readonly reconciler: AllZonesReconciler,
    @Inject(PLUGIN_REDIS_CLIENT) private readonly redis: PluginRedisClient,
  ) {}

  async reconcileAllRequested(): Promise<ReconcileAllResult> {
    const result = await this.runExclusive();
    if (result === null) throw new ConflictException('A NetBird reconcile of every zone is already running');
    return result;
  }

  async runExclusive(): Promise<ReconcileAllResult | null> {
    const token = randomUUID();
    if (!(await this.redis.setIfAbsent(RECONCILE_ALL_RUN_LOCK.key, token, RECONCILE_ALL_RUN_LOCK.ttlSeconds))) {
      return null;
    }
    try {
      return await this.reconciler.reconcileAll();
    } finally {
      await this.release(token);
    }
  }

  private async release(token: string): Promise<void> {
    try {
      if ((await this.redis.get(RECONCILE_ALL_RUN_LOCK.key)) === token) {
        await this.redis.del(RECONCILE_ALL_RUN_LOCK.key);
      }
    } catch (error) {
      this.logger.warn(`Failed to release the NetBird reconcile-all lock: ${getErrorMessage(error)}`);
    }
  }
}
