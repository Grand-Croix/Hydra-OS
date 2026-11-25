import { Test, TestingModule } from '@nestjs/testing';
import { REDIS_CLIENT } from 'src/common/redis';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { NETWORK_SCAN_RESULT_TTL_SECONDS } from '../../constants/lifecycle.constants';
import { ZctrlQueueService } from '../../queue/zctrl-queue.service';
import { ZctrlNetworkScanService } from '../network-scan.service';

const ZONE_ID = 'zone-1';
const SUBNET = '10.0.0.0/24';
const NOW = 1_700_000_000_000;

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    eval: vi.fn(async (_script: string, _keys: number, key: string, expected: string, next: string) => {
      if (store.get(key) !== expected) return 0;
      store.set(key, next);
      return 1;
    }),
  };
}

describe('ZctrlNetworkScanService', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let enqueueSagaJob: Mock;
  let warn: Mock;
  let service: ZctrlNetworkScanService;

  beforeEach(async () => {
    redis = fakeRedis();
    enqueueSagaJob = vi.fn().mockResolvedValue({ id: 'bull-1' });
    warn = vi.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ZctrlNetworkScanService,
        { provide: ZctrlQueueService, useValue: { enqueueSagaJob } },
        { provide: REDIS_CLIENT, useValue: redis },
        {
          provide: 'LoggerServiceZctrlNetworkScanService',
          useValue: { log: vi.fn(), warn, error: vi.fn(), debug: vi.fn(), verbose: vi.fn() },
        },
      ],
    }).compile();

    service = module.get(ZctrlNetworkScanService);
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  });

  afterEach(() => vi.useRealTimers());

  async function startedPlan(): Promise<string> {
    const { planId } = await service.startScan(ZONE_ID, SUBNET);
    return planId;
  }

  describe('startScan', () => {
    it('stores a pending plan stamped with the hub start time under the result ttl', async () => {
      const planId = await startedPlan();

      expect(planId).toMatch(/^scan-/);
      expect(enqueueSagaJob).toHaveBeenCalledWith(ZONE_ID, 'network_scan', planId, { subnet: SUBNET }, ZONE_ID);
      expect(redis.set).toHaveBeenCalledWith(
        `network-scan:result:${planId}`,
        expect.any(String),
        'EX',
        NETWORK_SCAN_RESULT_TTL_SECONDS,
      );
      await expect(service.getScanResult(planId)).resolves.toEqual({ status: 'pending', startedAtMs: NOW });
    });

    it('deletes the pending key and rethrows when the enqueue fails', async () => {
      enqueueSagaJob.mockRejectedValueOnce(new Error('queue down'));

      await expect(service.startScan(ZONE_ID, SUBNET)).rejects.toThrow('queue down');

      expect(redis.del).toHaveBeenCalledTimes(1);
      expect(redis.store.size).toBe(0);
    });
  });

  describe('getScanResult', () => {
    it('reports an absent key as expired rather than pending', async () => {
      await expect(service.getScanResult('scan-gone')).resolves.toEqual({ status: 'expired' });
    });

    it('throws on a stored value that is not json', async () => {
      redis.store.set('network-scan:result:scan-bad', '{not json');

      await expect(service.getScanResult('scan-bad')).rejects.toThrow();
    });

    it('throws on a stored value outside the plan schema', async () => {
      redis.store.set('network-scan:result:scan-odd', JSON.stringify({ status: 'running' }));

      await expect(service.getScanResult('scan-odd')).rejects.toThrow();
    });
  });

  describe('storeScanProgress', () => {
    it('merges the running stamp, deadline and budget onto a pending plan', async () => {
      const planId = await startedPlan();

      await service.storeScanProgress(planId, {
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 121_000,
        budgetMs: 120_000,
      });

      await expect(service.getScanResult(planId)).resolves.toEqual({
        status: 'pending',
        startedAtMs: NOW,
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 121_000,
        budgetMs: 120_000,
      });
    });

    it('records the running stamp alone when the zone controller published no deadline', async () => {
      const planId = await startedPlan();

      await service.storeScanProgress(planId, { runningAtMs: NOW + 1_000 });

      await expect(service.getScanResult(planId)).resolves.toEqual({
        status: 'pending',
        startedAtMs: NOW,
        runningAtMs: NOW + 1_000,
      });
    });

    it('keeps the first running stamp and takes a later deadline', async () => {
      const planId = await startedPlan();
      await service.storeScanProgress(planId, { runningAtMs: NOW + 1_000 });

      await service.storeScanProgress(planId, {
        runningAtMs: NOW + 5_000,
        deadlineAtMs: NOW + 125_000,
        budgetMs: 120_000,
      });

      await expect(service.getScanResult(planId)).resolves.toMatchObject({
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 125_000,
        budgetMs: 120_000,
      });
    });

    it('does not resurrect an absent plan', async () => {
      await service.storeScanProgress('scan-gone', { runningAtMs: NOW });

      expect(redis.store.size).toBe(0);
      await expect(service.getScanResult('scan-gone')).resolves.toEqual({ status: 'expired' });
    });

    it('does not downgrade a settled plan', async () => {
      const planId = await startedPlan();
      await service.storeScanResult(planId, 'complete', { results: {} });
      redis.set.mockClear();
      redis.eval.mockClear();

      await service.storeScanProgress(planId, { runningAtMs: NOW + 1_000, deadlineAtMs: NOW + 121_000 });

      expect(redis.set).not.toHaveBeenCalled();
      expect(redis.eval).not.toHaveBeenCalled();
      await expect(service.getScanResult(planId)).resolves.toMatchObject({ status: 'complete' });
    });

    it('drops the progress when the plan settles between the read and the write', async () => {
      const planId = await startedPlan();
      const pendingRaw = redis.store.get(`network-scan:result:${planId}`);
      redis.get.mockResolvedValue(pendingRaw ?? null);
      await service.storeScanResult(planId, 'complete', { results: {} });
      redis.eval.mockClear();

      await service.storeScanProgress(planId, { runningAtMs: NOW + 1_000, deadlineAtMs: NOW + 121_000 });

      expect(redis.eval).toHaveBeenCalledTimes(3);
      expect(JSON.parse(redis.store.get(`network-scan:result:${planId}`) ?? '{}')).toMatchObject({
        status: 'complete',
        completedAtMs: NOW,
      });
    });

    it('retries a contended progress write and lands it once the plan is unchanged', async () => {
      const planId = await startedPlan();
      redis.eval.mockImplementationOnce(async () => 0);

      await service.storeScanProgress(planId, {
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 121_000,
        budgetMs: 120_000,
      });

      expect(redis.eval).toHaveBeenCalledTimes(2);
      await expect(service.getScanResult(planId)).resolves.toMatchObject({
        status: 'pending',
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 121_000,
      });
    });
  });

  describe('storeScanResult', () => {
    it('keeps the timing fields and stamps the completion time on a complete result', async () => {
      const planId = await startedPlan();
      await service.storeScanProgress(planId, {
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 121_000,
        budgetMs: 120_000,
      });
      vi.setSystemTime(NOW + 4_000);

      await service.storeScanResult(planId, 'complete', { results: { [SUBNET]: { errored: false, results: {} } } });

      await expect(service.getScanResult(planId)).resolves.toEqual({
        status: 'complete',
        startedAtMs: NOW,
        runningAtMs: NOW + 1_000,
        deadlineAtMs: NOW + 121_000,
        budgetMs: 120_000,
        completedAtMs: NOW + 4_000,
        result: { scanResults: { results: { [SUBNET]: { errored: false, results: {} } } } },
      });
      expect(redis.set).toHaveBeenLastCalledWith(
        `network-scan:result:${planId}`,
        expect.any(String),
        'EX',
        NETWORK_SCAN_RESULT_TTL_SECONDS,
      );
    });

    it('stores the failure text on a failed result', async () => {
      const planId = await startedPlan();

      await service.storeScanResult(planId, 'failed', undefined, 'Scan step failed');

      await expect(service.getScanResult(planId)).resolves.toEqual({
        status: 'failed',
        startedAtMs: NOW,
        completedAtMs: NOW,
        error: 'Scan step failed',
      });
    });

    it('still writes a result whose pending key is gone', async () => {
      await service.storeScanResult('scan-late', 'complete', { results: {} });

      expect(redis.eval).not.toHaveBeenCalled();
      await expect(service.getScanResult('scan-late')).resolves.toEqual({
        status: 'complete',
        completedAtMs: NOW,
        result: { scanResults: { results: {} } },
      });
    });

    it('carries the running stamp a progress write landed between the read and the compare', async () => {
      const planId = await startedPlan();
      const key = `network-scan:result:${planId}`;
      redis.eval.mockImplementationOnce(async () => {
        redis.store.set(key, JSON.stringify({ status: 'pending', startedAtMs: NOW, runningAtMs: NOW + 1_000 }));
        return 0;
      });

      await service.storeScanResult(planId, 'complete', { results: {} });

      expect(redis.eval).toHaveBeenCalledTimes(2);
      expect(warn).not.toHaveBeenCalled();
      await expect(service.getScanResult(planId)).resolves.toEqual({
        status: 'complete',
        startedAtMs: NOW,
        runningAtMs: NOW + 1_000,
        completedAtMs: NOW,
        result: { scanResults: { results: {} } },
      });
    });

    it('lands the terminal result with a plain write and warns once every compare is lost', async () => {
      const planId = await startedPlan();
      redis.set.mockClear();
      redis.eval.mockImplementation(async () => 0);

      await service.storeScanResult(planId, 'failed', undefined, 'Scan step failed');

      expect(redis.eval).toHaveBeenCalledTimes(3);
      expect(redis.set).toHaveBeenCalledTimes(1);
      expect(redis.set).toHaveBeenCalledWith(
        `network-scan:result:${planId}`,
        expect.stringContaining('"status":"failed"'),
        'EX',
        NETWORK_SCAN_RESULT_TTL_SECONDS,
      );
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('after 3 contended writes'), planId);
      await expect(service.getScanResult(planId)).resolves.toEqual({
        status: 'failed',
        startedAtMs: NOW,
        completedAtMs: NOW,
        error: 'Scan step failed',
      });
    });
  });
});
