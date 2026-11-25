import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ServerLifecycleStatus } from '@repo/database';
import { formatDuration } from '@repo/utils';
import type Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { z } from 'zod';
import {
  PHONE_HOME_STEP_NAME,
  PhoneHomeDeadlineSchema,
  QualifyOrchestrationService,
} from './qualify-orchestration.service';

// the commissioning module's plan schema is private to that module and omits result
const planStepSchema = z.object({
  step_name: z.string().describe('Step identifier the zone controller or the hub wrote on the step'),
  status: z.string().describe('Step status: pending, running, blocked, complete, failed or cancelled'),
  started_at: z.number().nullable().optional().describe('Unix epoch seconds at which the step started running'),
  result: z.unknown().describe('Step result payload; the hub-owned phone_home step keeps its deadline here'),
  error: z.string().nullable().optional().describe('Failure text a writer left on the step'),
});

const planSchema = z
  .object({ steps: z.array(planStepSchema).optional().describe('Ordered steps of the saga plan') })
  .passthrough();

type PlanStep = z.infer<typeof planStepSchema>;

const PHONE_HOME_EXPIRED_CODE = 'ONB-02';

type QualifyFailurePath = Pick<
  QualifyOrchestrationService,
  'phoneHomeBudgetMs' | 'handleQualifyFailure' | 'setPhoneHomeFailed'
>;

// a step appended before deadlines were published measures from its start, like the lifecycle stuck sweep
function deadlineFromStart(step: PlanStep, budgetMs: number): number | null {
  return step.started_at == null ? null : step.started_at * 1000 + budgetMs;
}

@Injectable()
export class QualifyPhoneHomeSweeper {
  private running = false;

  constructor(
    private readonly prisma: PrismaClient,
    @Inject(QualifyOrchestrationService) private readonly qualifyOrchestration: QualifyFailurePath,
    private readonly configService: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(QualifyPhoneHomeSweeper.name) private readonly logger: LoggerService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'qualify-phone-home-sweeper' })
  async handleCron(): Promise<void> {
    const enabled = this.configService.get('QUALIFY_PHONE_HOME_SWEEP_ENABLED') !== 'false';
    if (!enabled) return;
    if (this.running) {
      this.logger.warn('Skipping the qualify phone-home sweep because the previous run is still active');
      return;
    }

    this.running = true;
    try {
      const failed = await this.sweep();
      if (failed > 0) this.logger.warn(`Failed ${failed} qualify device(s) whose installed OS never phoned home`);
    } catch (error) {
      this.logger.error(`The qualify phone-home sweep failed: ${getErrorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  async sweep(): Promise<number> {
    const waiting = await this.prisma.device.findMany({
      where: {
        role: null,
        deletedAt: null,
        zoneId: { not: null },
        lastJobId: { not: null },
        server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING },
      },
      select: { id: true, zoneId: true, lastJobId: true },
    });

    let failed = 0;
    for (const device of waiting) {
      if (!device.zoneId || !device.lastJobId) continue;
      try {
        if (await this.failIfExpired(device.id, device.zoneId, device.lastJobId)) failed++;
      } catch (error) {
        this.logger.error(`Qualify phone-home sweep failed for device ${device.id}: ${getErrorMessage(error)}`);
      }
    }
    return failed;
  }

  private async failIfExpired(deviceId: string, zoneId: string, planId: string): Promise<boolean> {
    const step = await this.readPhoneHomeStep(zoneId, planId);
    if (!step) return false;
    if (step.status === 'failed' && step.error?.startsWith(PHONE_HOME_EXPIRED_CODE)) {
      // an earlier sweep marked the step and stopped before the device followed
      await this.qualifyOrchestration.handleQualifyFailure(deviceId, step.error);
      return true;
    }
    if (step.status !== 'running') return false;

    const published = PhoneHomeDeadlineSchema.safeParse(step.result);
    const budgetMs = published.success ? published.data.budget_ms : this.qualifyOrchestration.phoneHomeBudgetMs();
    const deadlineAtMs = published.success ? published.data.deadline_at_ms : deadlineFromStart(step, budgetMs);
    if (deadlineAtMs === null || Date.now() < deadlineAtMs) return false;

    const detail = `The installed OS never phoned home within ${formatDuration(Math.round(budgetMs / 1000))}`;
    const reason = `${PHONE_HOME_EXPIRED_CODE} ${detail}`;
    const failure = {
      deadline_at_ms: deadlineAtMs,
      budget_ms: budgetMs,
      reason: { code: PHONE_HOME_EXPIRED_CODE, stage: null, detail },
    };
    // the step flips first and only from running, so a phone-home that lands in between keeps its win
    if (!(await this.qualifyOrchestration.setPhoneHomeFailed(deviceId, planId, reason, failure))) return false;
    this.logger.warn(`Qualify phone-home wait expired for device ${deviceId} (plan=${planId}): ${reason}`);
    await this.qualifyOrchestration.handleQualifyFailure(deviceId, reason);
    return true;
  }

  private async readPhoneHomeStep(zoneId: string, planId: string): Promise<PlanStep | null> {
    const raw = await this.redis.get(REDIS_KEYS.sagaPlanById(zoneId, planId));
    if (!raw) return null;

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      this.logger.warn(`Malformed saga plan JSON for ${planId} in zone ${zoneId}`);
      return null;
    }

    const parsed = planSchema.safeParse(json);
    if (!parsed.success) {
      this.logger.warn(`Malformed saga plan ${planId} in zone ${zoneId}: ${parsed.error.message}`);
      return null;
    }
    return parsed.data.steps?.find((step) => step.step_name === PHONE_HOME_STEP_NAME) ?? null;
  }
}
