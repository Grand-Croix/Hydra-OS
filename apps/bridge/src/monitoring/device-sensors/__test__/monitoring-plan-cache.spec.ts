import { describe, expect, it } from 'vitest';

import { bmcCredentials, type BmcCredentials } from '../../../common/bmc.types';
import { deviceMonitoringPlan } from '../../../common/redis/redis-keys';
import { atomEnvelopeOkSchema } from '../../../device-record/atom/atom-envelope';
import { GpuLayout, type DeviceVendorHints, type VendorHints } from '../device-sensors.types';
import { RedisMonitoringPlanCache, type PlanCacheRedis } from '../monitoring-plan-cache';

const CREDS: BmcCredentials = bmcCredentials('10.0.0.1', 'USERID', 'secret');

const HINTS: VendorHints = {
  baselineChassisId: '1',
  baselineUrlTrailingSlash: false,
  gpuLayout: GpuLayout.NONE,
  gpuCount: 2,
  gpuSlots: [],
  gpuChassisIds: [],
  gpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/GPU1', '/redfish/v1/Systems/1/Processors/GPU2'],
  gpuTempSensorPaths: ['/redfish/v1/Chassis/1/Sensors/90L0', ''],
  cpuProcessorPaths: ['/redfish/v1/Systems/1/Processors/CPU1'],
  drivePaths: ['/redfish/v1/Systems/1/Storage/C/Drives/D1'],
  nicPaths: ['/redfish/v1/Systems/1/EthernetInterfaces/N1'],
};

class FakeRedis implements PlanCacheRedis {
  store = new Map<string, string>();
  expireCalls: Array<[string, number]> = [];
  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async delete(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }
  async set(key: string, value: string): Promise<unknown> {
    this.store.set(key, value);
    return 'OK';
  }
  async expire(key: string, seconds: number): Promise<boolean> {
    this.expireCalls.push([key, seconds]);
    return this.store.has(key);
  }
}

class CountingHints implements DeviceVendorHints {
  calls = 0;
  constructor(private readonly hints: VendorHints) {}
  async get(): Promise<VendorHints> {
    this.calls += 1;
    return this.hints;
  }
}

describe('RedisMonitoringPlanCache', () => {
  it('detects on a cold miss and persists an enveloped atom', async () => {
    const redis = new FakeRedis();
    const inner = new CountingHints(HINTS);
    const cache = new RedisMonitoringPlanCache(redis, inner);

    const result = await cache.get('42', CREDS);

    expect(result).toEqual(HINTS);
    expect(inner.calls).toBe(1);
    const raw = redis.store.get(deviceMonitoringPlan('42'));
    expect(raw).toBeDefined();
    const envelope = JSON.parse(raw ?? '');
    expect(envelope.status).toBe('ok');
    expect(envelope.value).toEqual(HINTS);
  });

  it('serves a warm hit from redis without re-detecting and rolls the ttl', async () => {
    const redis = new FakeRedis();
    const inner = new CountingHints(HINTS);
    const cache = new RedisMonitoringPlanCache(redis, inner);

    await cache.get('42', CREDS);
    const second = await cache.get('42', CREDS);

    expect(second).toEqual(HINTS);
    expect(inner.calls).toBe(1);
    expect(redis.expireCalls).toContainEqual([deviceMonitoringPlan('42'), 3600]);
  });

  it('lets a new owning bridge read the plan from redis without detecting', async () => {
    const redis = new FakeRedis();
    await new RedisMonitoringPlanCache(redis, new CountingHints(HINTS)).get('42', CREDS);

    const newOwnerInner = new CountingHints(HINTS);
    const result = await new RedisMonitoringPlanCache(redis, newOwnerInner).get('42', CREDS);

    expect(result).toEqual(HINTS);
    expect(newOwnerInner.calls).toBe(0);
  });

  it('falls back to detection when the atom is corrupt', async () => {
    const redis = new FakeRedis();
    redis.store.set(deviceMonitoringPlan('42'), '{"status":"ok","value":{"gpuCount":"not-a-number"}}');
    const inner = new CountingHints(HINTS);

    const result = await new RedisMonitoringPlanCache(redis, inner).get('42', CREDS);

    expect(result).toEqual(HINTS);
    expect(inner.calls).toBe(1);
  });
  it('writes an envelope the strict reader schema accepts', async () => {
    const redis = new FakeRedis();
    await new RedisMonitoringPlanCache(redis, new CountingHints(HINTS)).get('42', CREDS);

    const raw = redis.store.get(deviceMonitoringPlan('42'));
    expect(raw).toBeDefined();
    expect(atomEnvelopeOkSchema.safeParse(JSON.parse(raw as string)).success).toBe(true);
  });

  it('returns the cached hints even when the ttl refresh throws', async () => {
    const redis = new FakeRedis();
    await new RedisMonitoringPlanCache(redis, new CountingHints(HINTS)).get('42', CREDS);
    redis.expire = async () => {
      throw new Error('redis down');
    };
    const inner = new CountingHints(HINTS);

    const result = await new RedisMonitoringPlanCache(redis, inner).get('42', CREDS);

    expect(result).toEqual(HINTS);
    expect(inner.calls).toBe(0);
  });

  it('returns the detected hints even when the cache write throws', async () => {
    const redis = new FakeRedis();
    redis.set = async () => {
      throw new Error('redis down');
    };
    const inner = new CountingHints(HINTS);

    const result = await new RedisMonitoringPlanCache(redis, inner).get('42', CREDS);

    expect(result).toEqual(HINTS);
    expect(inner.calls).toBe(1);
  });
});
