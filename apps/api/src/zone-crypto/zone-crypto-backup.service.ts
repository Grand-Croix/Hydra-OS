import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  ZoneCryptoCacheBlobSchema,
  zoneCryptoBootstrapLockRedisKey,
  zoneCryptoCacheRedisKey,
} from '@repo/hub-zctrl-protocol';
import Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { z } from 'zod';
import { type BridgeCryptoBackupRow, ZoneCryptoRepository } from './zone-crypto.repository';

const ZONES_PER_MGET = 250;

export const RESTORE_IF_ABSENT_LUA = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
if redis.call('SET', KEYS[1], ARGV[1], 'NX') then return 1 end
return 0
`;

const RestoreResultSchema = z.union([z.literal(0), z.literal(1)]);

@Injectable()
export class ZoneCryptoBackupService implements OnApplicationBootstrap {
  private running = false;
  private readonly restoreEnabled: boolean;

  constructor(
    private readonly repository: ZoneCryptoRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    configService: ConfigService,
    @Logger(ZoneCryptoBackupService.name) private readonly logger: LoggerService,
  ) {
    this.restoreEnabled = configService.get<string>('ZONE_CRYPTO_BACKUP_RESTORE_ENABLED') !== 'false';
  }

  onApplicationBootstrap(): void {
    if (!this.restoreEnabled) {
      this.logger.warn(
        'ZONE_CRYPTO_BACKUP_RESTORE_ENABLED=false: zone_crypto backups are still captured but never restored to Redis',
      );
    }
    void this.handleCron();
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: 'zone-crypto-backup-reconciler' })
  async handleCron(): Promise<void> {
    if (this.running) {
      this.logger.warn('Skipping zone_crypto backup reconcile, previous run still in flight');
      return;
    }
    this.running = true;
    try {
      await this.reconcile();
    } catch (error) {
      this.logger.error(`zone_crypto backup reconcile failed: ${getErrorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async reconcile(): Promise<void> {
    const rows = await this.repository.listZctrlCryptoBackups();
    for (let start = 0; start < rows.length; start += ZONES_PER_MGET) {
      const batch = rows.slice(start, start + ZONES_PER_MGET);
      const values = await this.redis.mget(
        batch.flatMap((row) => [zoneCryptoCacheRedisKey(row.zoneId), zoneCryptoBootstrapLockRedisKey(row.zoneId)]),
      );
      for (const [index, row] of batch.entries()) {
        try {
          await this.syncZone(row, values[index * 2] ?? null, values[index * 2 + 1] ?? null);
        } catch (error) {
          this.logger.error(`zone_crypto backup sync failed for zone ${row.zoneId}: ${getErrorMessage(error)}`);
        }
      }
    }
  }

  private async syncZone(row: BridgeCryptoBackupRow, cached: string | null, lock: string | null): Promise<void> {
    if (lock !== null) return;
    if (cached !== null) {
      await this.capture(row, cached);
      return;
    }
    if (row.bridgeCryptoBlob !== null) await this.restore(row, row.bridgeCryptoBlob);
  }

  private async capture(row: BridgeCryptoBackupRow, cached: string): Promise<void> {
    if (cached === row.bridgeCryptoBlob) return;
    const parsed = ZoneCryptoCacheBlobSchema.safeParse(cached);
    if (!parsed.success) {
      this.logger.error(
        `zone_crypto in Redis for zone ${row.zoneId} is not an at-rest envelope (${parsed.error.issues[0]?.message ?? 'invalid'}); not backing it up`,
      );
      return;
    }
    const saved = await this.repository.saveZctrlCryptoBackup({
      zoneId: row.zoneId,
      generation: row.generation,
      blob: parsed.data,
      capturedAt: new Date(),
    });
    if (!saved) {
      this.logger.debug(`zone_crypto backup for zone ${row.zoneId} skipped: enrollment changed mid-reconcile`);
      return;
    }
    if (row.bridgeCryptoBlob === null) {
      this.logger.log(`Backed up zone_crypto for zone ${row.zoneId}`);
    } else {
      this.logger.warn(`zone_crypto for zone ${row.zoneId} changed in Redis; replaced the backup`);
    }
  }

  private async restore(row: BridgeCryptoBackupRow, blob: string): Promise<void> {
    const { zoneId } = row;
    if (!this.restoreEnabled) {
      this.logger.debug(`zone_crypto missing from Redis for zone ${zoneId}; restore disabled`);
      return;
    }
    const current = await this.repository.findZctrlCryptoBackup(zoneId);
    if (current === null || current.generation !== row.generation || current.bridgeCryptoBlob !== blob) {
      this.logger.debug(`zone_crypto restore for zone ${zoneId} skipped: enrollment changed mid-reconcile`);
      return;
    }
    const result = RestoreResultSchema.parse(
      await this.redis.eval(
        RESTORE_IF_ABSENT_LUA,
        2,
        zoneCryptoCacheRedisKey(zoneId),
        zoneCryptoBootstrapLockRedisKey(zoneId),
        blob,
      ),
    );
    if (result === 1) {
      this.logger.warn(`zone_crypto was missing from Redis for zone ${zoneId}; restored it from the backup`);
    }
  }
}
