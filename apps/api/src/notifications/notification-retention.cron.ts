import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@repo/database';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { pruneInBatches } from 'src/common/prune-in-batches';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';

export const RETENTION_DAYS = 90;
export const BATCH_SIZE = 5_000;
export const MAX_BATCHES = 20;

const NOTIFICATION_TABLE = Prisma.sql`"Notification"`;

@Injectable()
export class NotificationRetentionCron {
  constructor(
    private readonly prisma: PrismaClient,
    @Logger(NotificationRetentionCron.name) private readonly logger: LoggerService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { name: 'notification-retention' })
  async pruneReadNotifications(): Promise<void> {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    try {
      // Unread rows stay, and so do hidden rows: they are the idempotency record for an email-only delivery.
      const { deleted, remaining } = await pruneInBatches(this.prisma, {
        table: NOTIFICATION_TABLE,
        predicate: Prisma.sql`visible = true AND "readAt" < ${cutoff}`,
        batchSize: BATCH_SIZE,
        maxBatches: MAX_BATCHES,
        countRemaining: () => this.prisma.notification.count({ where: { visible: true, readAt: { lt: cutoff } } }),
      });
      if (deleted > 0) {
        this.logger.log(`Purged ${deleted} read notifications older than ${RETENTION_DAYS} days`);
      }
      if (remaining > 0) {
        this.logger.warn(
          `Notification retention hit its batch cap; ${remaining} read notifications remain older than ${RETENTION_DAYS} days`,
        );
      }
    } catch (error) {
      this.logger.error(`Notification retention cleanup failed: ${getErrorMessage(error)}`);
    }
  }
}
