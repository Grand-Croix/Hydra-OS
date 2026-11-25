import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { Logger } from 'src/common/decorators/logger.decorator';
import { REDIS_CLIENT } from 'src/common/redis';
import { LoggerService } from 'src/logger/logger.service';
import { z } from 'zod';
import { NETWORK_SCAN_RESULT_TTL_SECONDS } from '../constants/lifecycle.constants';
import { ZctrlQueueService } from '../queue/zctrl-queue.service';

function resultKey(planId: string): string {
  return `network-scan:result:${planId}`;
}

// compare-and-set on the raw value: a plan that settled between the read and the write keeps its result and loses only this stamp
const SET_IF_VALUE_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  return 1
end
return 0
`;
const PROGRESS_WRITE_ATTEMPTS = 3;

// hub clock for every stamp except deadlineAtMs, which the zone controller published on its own clock
const storedScanSchema = z.object({
  status: z.enum(['pending', 'complete', 'failed']),
  result: z.object({ scanResults: z.record(z.unknown()) }).optional(),
  error: z.string().optional(),
  startedAtMs: z.number().int().optional(),
  runningAtMs: z.number().int().optional(),
  deadlineAtMs: z.number().int().optional(),
  budgetMs: z.number().int().optional(),
  completedAtMs: z.number().int().optional(),
});

export type StoredNetworkScan = z.infer<typeof storedScanSchema>;

// an absent key is a plan the TTL removed; it is never still pending and carries nothing else
export type NetworkScanPollResult = StoredNetworkScan | { status: 'expired'; result?: never; error?: never };

export interface NetworkScanProgress {
  runningAtMs: number;
  deadlineAtMs?: number;
  budgetMs?: number;
}

@Injectable()
export class ZctrlNetworkScanService {
  constructor(
    private readonly zctrlQueueService: ZctrlQueueService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(ZctrlNetworkScanService.name)
    private readonly logger: LoggerService,
  ) {}

  async startScan(zoneId: string, subnet: string): Promise<{ success: true; planId: string }> {
    const planId = `scan-${randomUUID()}`;

    this.logger.log(`Starting network scan: zone=${zoneId}, subnet=${subnet}`, planId);

    await this.write(planId, { status: 'pending', startedAtMs: Date.now() });

    let bullmqJob;
    try {
      bullmqJob = await this.zctrlQueueService.enqueueSagaJob(zoneId, 'network_scan', planId, { subnet }, zoneId);
    } catch (error) {
      await this.redis.del(resultKey(planId));
      throw error;
    }

    this.logger.log(`network_scan saga enqueued: planId=${planId}, bullmqJobId=${bullmqJob.id}`, planId);

    return { success: true, planId };
  }

  async getScanResult(planId: string): Promise<NetworkScanPollResult> {
    return (await this.read(planId)) ?? { status: 'expired' };
  }

  // keeps the first runningAtMs; an expired plan is not resurrected and a settled one is not downgraded
  async storeScanProgress(planId: string, progress: NetworkScanProgress): Promise<void> {
    for (let attempt = 0; attempt < PROGRESS_WRITE_ATTEMPTS; attempt += 1) {
      const entry = await this.readEntry(planId);
      if (entry === null || entry.stored.status !== 'pending') return;

      const next: StoredNetworkScan = {
        ...entry.stored,
        runningAtMs: entry.stored.runningAtMs ?? progress.runningAtMs,
        deadlineAtMs: progress.deadlineAtMs ?? entry.stored.deadlineAtMs,
        budgetMs: progress.budgetMs ?? entry.stored.budgetMs,
      };
      if (await this.writeIfUnchanged(planId, entry.raw, next)) return;
    }
    this.logger.warn(
      `Network scan progress dropped after ${PROGRESS_WRITE_ATTEMPTS} contended writes: planId=${planId}`,
      planId,
    );
  }

  async storeScanResult(
    planId: string,
    status: 'complete' | 'failed',
    result?: Record<string, unknown>,
    error?: string,
  ): Promise<void> {
    const terminal = (stored: StoredNetworkScan | undefined): StoredNetworkScan => {
      const data: StoredNetworkScan = {
        status,
        startedAtMs: stored?.startedAtMs,
        runningAtMs: stored?.runningAtMs,
        deadlineAtMs: stored?.deadlineAtMs,
        budgetMs: stored?.budgetMs,
        completedAtMs: Date.now(),
      };
      if (result) {
        data.result = { scanResults: result };
      }
      if (error) {
        data.error = error;
      }
      return data;
    };

    for (let attempt = 1; ; attempt += 1) {
      const entry = await this.readEntry(planId);
      const data = terminal(entry?.stored);
      if (entry !== null) {
        if (await this.writeIfUnchanged(planId, entry.raw, data)) break;
        if (attempt < PROGRESS_WRITE_ATTEMPTS) continue;
        this.logger.warn(
          `Network scan result landed after ${PROGRESS_WRITE_ATTEMPTS} contended writes: planId=${planId}`,
          planId,
        );
      }
      // a terminal result must land: an absent plan has no stamp to race, a contended one keeps the last stamp read
      await this.write(planId, data);
      break;
    }
    this.logger.log(`Stored network scan result: planId=${planId}, status=${status}`, planId);
  }

  private async read(planId: string): Promise<StoredNetworkScan | null> {
    return (await this.readEntry(planId))?.stored ?? null;
  }

  private async readEntry(planId: string): Promise<{ raw: string; stored: StoredNetworkScan } | null> {
    const raw = await this.redis.get(resultKey(planId));
    return raw ? { raw, stored: storedScanSchema.parse(JSON.parse(raw)) } : null;
  }

  private async writeIfUnchanged(planId: string, expectedRaw: string, data: StoredNetworkScan): Promise<boolean> {
    const written = await this.redis.eval(
      SET_IF_VALUE_LUA,
      1,
      resultKey(planId),
      expectedRaw,
      JSON.stringify(data),
      NETWORK_SCAN_RESULT_TTL_SECONDS,
    );
    return written === 1;
  }

  private async write(planId: string, data: StoredNetworkScan): Promise<void> {
    await this.redis.set(resultKey(planId), JSON.stringify(data), 'EX', NETWORK_SCAN_RESULT_TTL_SECONDS);
  }
}
