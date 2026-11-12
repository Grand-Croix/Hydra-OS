import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { ZoneTelegrafConfig } from '@repo/monitoring-common';
import Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { atomsMatch, REDIS_CLIENT, scanKeys } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { TelegrafConfigPublisherService } from './telegraf-config-publisher.service';

const TELEGRAF_SCAN_PATTERN = '*:config:telegraf';
// zone-global key only: `{zoneUuid}:config:telegraf`
const TELEGRAF_ZONE_KEY_RE = /^([^:]+):config:telegraf$/;

// background job, no request context: cross-tenant by design.
@Injectable()
export class TelegrafConfigReconcilerService implements OnApplicationBootstrap {
  private running = false;
  private retrying = false;
  private scanPending = false;

  constructor(
    private readonly publisher: TelegrafConfigPublisherService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(TelegrafConfigReconcilerService.name) private readonly logger: LoggerService,
  ) {}

  // saves publish eagerly, so the scan only heals drift: once at boot, then daily
  onApplicationBootstrap(): void {
    void this.handleCron();
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { name: 'telegraf-config-reconciler' })
  async handleCron(): Promise<void> {
    if (this.running) {
      this.logger.warn('Skipping telegraf config reconcile, previous run still in flight');
      return;
    }
    this.running = true;
    try {
      await this.reconcile();
      this.scanPending = false;
    } catch (error) {
      this.logger.error(`Telegraf config reconcile failed: ${getErrorMessage(error)}`);
      // a failed scan, at boot especially, is retried each minute instead of waiting for the next midnight
      this.scanPending = true;
    } finally {
      this.running = false;
    }
  }

  // cheap: touches only zones whose publish or announcement failed; skipped while a pass or scan runs, the next minute retries
  @Cron(CronExpression.EVERY_MINUTE, { name: 'telegraf-config-publish-retry' })
  async retryFailed(): Promise<void> {
    if (this.retrying || this.running) return;
    this.retrying = true;
    try {
      await this.publisher.retryFailed();
      if (this.scanPending) await this.handleCron();
    } finally {
      this.retrying = false;
    }
  }

  async reconcile(): Promise<void> {
    // redis before the db (reverse of write order), else a zone deleted between the reads is republished.
    const published = await this.scanPublished();
    const desired = await this.publisher.derive();
    const publishedByZone = new Map(published.map((entry) => [entry.zoneId, entry.atom]));
    const liveZoneIds = new Set(desired.map((entry) => entry.zoneId));

    for (const entry of desired) {
      const current = publishedByZone.get(entry.zoneId);
      if (current !== undefined && atomsMatch(entry.atom, current)) continue;
      try {
        if (await this.publisher.write(entry)) {
          this.logger.warn(
            `Reconciled telegraf config for zone ${entry.zoneId} (${current === undefined ? 'missing' : 'divergent'})`,
          );
        }
      } catch (error) {
        this.logger.error(`Failed to republish telegraf config for zone ${entry.zoneId}: ${getErrorMessage(error)}`);
        // publishZone retries and, if it fails again, enrols the zone for the per-minute retry
        await this.publisher.publishZone(entry.zoneId);
      }
    }

    for (const entry of published) {
      if (liveZoneIds.has(entry.zoneId)) continue;
      try {
        await this.publisher.clear(entry.zoneId);
        this.logger.warn(`Cleared orphaned telegraf config atom for zone ${entry.zoneId}`);
      } catch (error) {
        this.logger.error(
          `Failed to clear orphaned telegraf config for zone ${entry.zoneId}: ${getErrorMessage(error)}`,
        );
        await this.publisher.publishZone(entry.zoneId);
      }
    }
  }

  private async scanPublished(): Promise<Array<{ zoneId: string; atom: ZoneTelegrafConfig | null }>> {
    const keys = await scanKeys(this.redis, TELEGRAF_SCAN_PATTERN);
    const zoneIds = keys
      .map((key) => TELEGRAF_ZONE_KEY_RE.exec(key)?.[1])
      .filter((zoneId): zoneId is string => zoneId !== undefined);
    return Promise.all(
      zoneIds.map(async (zoneId) => {
        try {
          return { zoneId, atom: await this.publisher.readPublished(zoneId) };
        } catch (error) {
          this.logger.warn(
            `Failed to read telegraf config for zone ${zoneId}: ${getErrorMessage(error)}, treating as divergent`,
          );
          return { zoneId, atom: null };
        }
      }),
    );
  }
}
