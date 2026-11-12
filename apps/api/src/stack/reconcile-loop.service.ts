import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';

import { StackEngineService } from './stack-engine.service';

// Elects one leader through a Redis lease; only the leader runs the engine.
// The renew (get + pexpire) is not atomic, so two replicas can briefly both lead.
@Injectable()
export class ReconcileLoopService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ReconcileLoopService.name);
  private readonly instanceId = randomUUID();
  private readonly tickMs: number;
  private readonly leaseMs: number;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private leading = false;

  constructor(
    private readonly engineService: StackEngineService,
    private readonly config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {
    this.tickMs = Number(this.config.get('STACK_RECONCILE_TICK_MS') ?? 5000);
    // The lease outlives a slow tick so leadership isn't dropped mid-wave.
    this.leaseMs = this.tickMs * 3;
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), this.tickMs);
    this.log.log(`reconcile loop started (tick=${this.tickMs}ms, instance=${this.instanceId})`);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    if (this.leading) this.relinquish();
    try {
      if ((await this.redis.get(REDIS_KEYS.stackReconcileLeader)) === this.instanceId) {
        await this.redis.del(REDIS_KEYS.stackReconcileLeader);
      }
    } catch (error) {
      this.log.warn(`releasing the reconcile lease failed: ${getErrorMessage(error)}`);
    }
  }

  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const leader = await this.acquireOrRenew();
      if (leader && !this.leading) await this.assume();
      else if (!leader && this.leading) this.relinquish();
      if (!leader) return;

      await this.engineService.reconcileControlState();
      await this.engineService.tickAndSync();
    } catch (error) {
      this.log.error(`reconcile tick failed: ${getErrorMessage(error)}`);
    } finally {
      this.ticking = false;
    }
  }

  private async assume(): Promise<void> {
    await this.engineService.becomeLeader();
    this.leading = true;
  }

  private relinquish(): void {
    this.leading = false;
    this.engineService.resignLeader();
  }

  private async acquireOrRenew(): Promise<boolean> {
    const key = REDIS_KEYS.stackReconcileLeader;
    const acquired = await this.redis.set(key, this.instanceId, 'PX', this.leaseMs, 'NX');
    if (acquired === 'OK') return true;
    if ((await this.redis.get(key)) === this.instanceId) {
      await this.redis.pexpire(key, this.leaseMs);
      return true;
    }
    return false;
  }
}
