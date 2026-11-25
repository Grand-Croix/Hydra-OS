import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@repo/database';
import type Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { REDIS_CLIENT } from 'src/common/redis';
import { pendingSanitizationReports, TTL_PENDING_SANITIZATION_REPORTS_SECONDS } from 'src/common/redis/redis-keys';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { sanitizationReportSchema, type SanitizationReport } from 'src/zctrl/types/queue.types';
import { z } from 'zod';

const pendingReportSchema = z.object({
  actionType: z.string().describe('Saga that triggered the wipe'),
  planId: z.string().optional().describe('Zone controller plan id the report arrived under'),
  report: sanitizationReportSchema.describe('Report as received from the zone controller'),
});

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

@Injectable()
export class SanitizationReportService {
  @Logger()
  private readonly logger!: LoggerService;

  constructor(
    private prisma: PrismaClient,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async createFromStepResult(
    deviceId: string,
    actionType: string,
    report: SanitizationReport,
    planId?: string,
  ): Promise<void> {
    const device = await this.findDevice(deviceId);

    if (!device) {
      this.logger.warn(`Cannot persist sanitization report: no device found for id ${deviceId}`);
      return;
    }

    // Reports FK to Server, and creating the row here would pre-empt the qualify claim (its createMany must win).
    // A first commission wipes before qualify creates the row, so hold the report until persistPending runs.
    if (!device.server) {
      await this.holdUntilServerExists(deviceId, actionType, report, planId);
      return;
    }

    await this.persist(device.id, device.server.id, actionType, report, planId);
    // A Server row created by a path that never flushes (power control, lifecycle writeServer) strands held reports.
    await this.persistPending(device.id);
  }

  // Called once the device's Server row exists; idempotent because persist upserts on (serverId, jobId).
  async persistPending(deviceId: string): Promise<void> {
    const key = pendingSanitizationReports(deviceId);
    const entries = await this.redis.hgetall(key);
    const jobIds = Object.keys(entries);
    if (jobIds.length === 0) return;

    const device = await this.findDevice(deviceId);
    if (!device?.server) return;

    for (const jobId of jobIds) {
      const parsed = pendingReportSchema.safeParse(parseJson(entries[jobId]));
      if (parsed.success) {
        const { actionType, report, planId } = parsed.data;
        await this.persist(device.id, device.server.id, actionType, report, planId);
      } else {
        this.logger.error(`Discarding unreadable held sanitization report for device ${deviceId} (job=${jobId})`);
      }
      await this.redis.hdel(key, jobId);
    }
  }

  private findDevice(deviceId: string) {
    return this.prisma.device.findUnique({
      where: { id: deviceId, deletedAt: null },
      select: { id: true, server: { select: { id: true } } },
    });
  }

  private async holdUntilServerExists(
    deviceId: string,
    actionType: string,
    report: SanitizationReport,
    planId: string | undefined,
  ): Promise<void> {
    const jobId = report.job_id ?? planId ?? `unknown-${deviceId}`;
    const overallResult = report.overall_result ?? 'fail';
    const key = pendingSanitizationReports(deviceId);
    const entry = JSON.stringify({ actionType, planId, report });
    // same rule as the upsert: only a pass replaces a held report for the same job
    if (overallResult === 'pass') {
      await this.redis.hset(key, jobId, entry);
    } else {
      await this.redis.hsetnx(key, jobId, entry);
    }
    await this.redis.expire(key, TTL_PENDING_SANITIZATION_REPORTS_SECONDS);
    this.logger.warn(
      `Holding sanitization report until device ${deviceId} has a Server row (action=${actionType}, result=${overallResult}, job=${jobId})`,
      planId,
    );
    // the qualify claim can create the row between the lookup above and the hold
    await this.persistPending(deviceId);
  }

  private async persist(
    deviceId: string,
    serverId: string,
    actionType: string,
    report: SanitizationReport,
    planId: string | undefined,
  ): Promise<void> {
    const jobId = report.job_id ?? planId ?? `unknown-${deviceId}`;
    const overallResult = report.overall_result ?? 'fail';
    const mode = report.mode ?? 'full';

    // An unparseable timestamp must NOT drop the audit record — fall back to now.
    const parseOr = (value: string | undefined, fallback: Date): Date => {
      if (value === undefined) return fallback;
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? fallback : d;
    };
    const now = new Date();
    const startedAt = parseOr(report.started_at, now);
    const completedAt = parseOr(report.completed_at, now);

    const row = {
      serverId,
      jobId,
      actionType,
      mode,
      result: overallResult,
      startedAt,
      completedAt,
      duration: report.duration_seconds ?? 0,
      report: report as unknown as Prisma.InputJsonValue,
    };
    await this.prisma.sanitizationReport.upsert({
      where: { serverId_jobId: { serverId, jobId } },
      create: row,
      update: overallResult === 'pass' ? row : {},
    });

    this.logger.log(
      `Sanitization report persisted for server ${serverId} of device ${deviceId} (action=${actionType}, result=${overallResult}, job=${jobId})`,
    );
  }
}
