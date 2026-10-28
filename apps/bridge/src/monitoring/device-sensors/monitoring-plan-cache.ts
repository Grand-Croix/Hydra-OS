import { z } from 'zod';

import type { BmcCredentials } from '../../common/bmc.types';
import { getErrorMessage } from '../../common/error-utils';
import { deviceMonitoringPlan } from '../../common/redis/redis-keys';
import type { AtomEnvelopeOk } from '../../device-record/atom/atom-envelope';
import { readAtom, type AtomCache } from '../../device-record/atom/atom-fetcher';
import { logWarning } from '../../logger/logger.service';

import { GpuLayout, type DeviceVendorHints, type VendorHints } from './device-sensors.types';

const PLAN_TTL_SECONDS = 3600;

export interface PlanCacheRedis extends AtomCache {
  set(key: string, value: string, ttl?: number, jobId?: string): Promise<unknown>;
  expire(key: string, seconds: number, jobId?: string): Promise<boolean>;
}

// The materialized plan's deterministic seed: buildGroupedScrapePlan(hints) is pure, so persisting
// the detected vendor hints is equivalent to persisting the plan without serializing rich Extracts.
const MonitoringPlanValueSchema = z.object({
  baselineChassisId: z.string(),
  baselineUrlTrailingSlash: z.boolean(),
  gpuLayout: z.nativeEnum(GpuLayout),
  gpuCount: z.number().int(),
  gpuSlots: z.array(z.number()),
  gpuChassisIds: z.array(z.string()),
  gpuProcessorPaths: z.array(z.string()),
  gpuTempSensorPaths: z.array(z.string()),
  cpuProcessorPaths: z.array(z.string()),
  drivePaths: z.array(z.string()),
  nicPaths: z.array(z.string()),
});

// The bridge compiles with strictNullChecks off, under which zod infers every field optional, so
// the validated atom is rebuilt into a fully-populated VendorHints rather than returned directly.
function toVendorHints(v: z.infer<typeof MonitoringPlanValueSchema>): VendorHints {
  return {
    baselineChassisId: v.baselineChassisId,
    baselineUrlTrailingSlash: v.baselineUrlTrailingSlash,
    gpuLayout: v.gpuLayout,
    gpuCount: v.gpuCount,
    gpuSlots: v.gpuSlots ?? [],
    gpuChassisIds: v.gpuChassisIds ?? [],
    gpuProcessorPaths: v.gpuProcessorPaths ?? [],
    gpuTempSensorPaths: v.gpuTempSensorPaths ?? [],
    cpuProcessorPaths: v.cpuProcessorPaths ?? [],
    drivePaths: v.drivePaths ?? [],
    nicPaths: v.nicPaths ?? [],
  };
}

// Fronts the in-memory vendor-hint cache with a zone-shared Redis atom so a bridge restart or an
// ownership rebalance reuses the plan (no BMC re-detection); the TTL rolls on every read.
export class RedisMonitoringPlanCache implements DeviceVendorHints {
  constructor(
    private readonly cache: PlanCacheRedis,
    private readonly inner: DeviceVendorHints,
    private readonly jobId: string = '',
  ) {}

  async get(deviceId: string, creds: BmcCredentials): Promise<VendorHints> {
    const key = deviceMonitoringPlan(deviceId);
    const cached = await readAtom(this.cache, key, MonitoringPlanValueSchema, { jobId: this.jobId });
    if (cached !== null) {
      // The plan is in hand; a failed TTL roll must not discard it — Redis is an optimization, not a gate.
      try {
        await this.cache.expire(key, PLAN_TTL_SECONDS, this.jobId);
      } catch (error) {
        await logWarning(`plan-cache TTL refresh failed: ${getErrorMessage(error)}`, { jobId: this.jobId });
      }
      return toVendorHints(cached);
    }
    const detected = await this.inner.get(deviceId, creds);
    // A write failure must not discard the freshly detected hints — return them regardless.
    try {
      await this.write(key, detected);
    } catch (error) {
      await logWarning(`plan-cache write failed: ${getErrorMessage(error)}`, { jobId: this.jobId });
    }
    return detected;
  }

  private async write(key: string, hints: VendorHints): Promise<void> {
    const envelope: AtomEnvelopeOk = { status: 'ok', value: hints, written_at: Date.now(), request_id: null };
    await this.cache.set(key, JSON.stringify(envelope), PLAN_TTL_SECONDS, this.jobId);
  }
}
