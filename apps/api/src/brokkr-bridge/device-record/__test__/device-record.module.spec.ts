import type { ConfigService } from '@nestjs/config';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEVICE_DATA_RECONCILE_JOB, DEVICE_DATA_RECONCILE_SCHEDULE } from '../device-data-reconcile.types';
import { DeviceRecordModule } from '../device-record.module';
import { LIVE_OS_REPUBLISH_ALL_JOB, LIVE_OS_REPUBLISH_ALL_MARKER } from '../live-os-republish.types';

function buildModule(enabled?: string, markerSet: 'OK' | null = null) {
  const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
  const removeJobScheduler = vi.fn().mockResolvedValue(undefined);
  const queue = { upsertJobScheduler, removeJobScheduler } as unknown as Queue;
  const configService = { get: vi.fn().mockReturnValue(enabled) } as unknown as ConfigService;
  const liveOsAdd = vi.fn().mockResolvedValue(undefined);
  const liveOsQueue = { add: liveOsAdd } as unknown as Queue;
  const redisSet = vi.fn().mockResolvedValue(markerSet);
  const redisDel = vi.fn().mockResolvedValue(1);
  const redis = { set: redisSet, del: redisDel } as unknown as Redis;
  const dataSync = createDeviceTelemetrySyncMock();
  const { backfill } = dataSync;
  const module = new DeviceRecordModule(queue, configService, liveOsQueue, redis, dataSync);
  return { module, upsertJobScheduler, removeJobScheduler, liveOsAdd, redisSet, redisDel, backfill };
}

describe('DeviceRecordModule.onModuleInit', () => {
  beforeEach(() => vi.clearAllMocks());

  it('registers the reconciler scheduler under the job name with the configured pattern', async () => {
    const { module, upsertJobScheduler, removeJobScheduler } = buildModule();

    await module.onModuleInit();

    expect(removeJobScheduler).not.toHaveBeenCalled();
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      DEVICE_DATA_RECONCILE_JOB,
      { pattern: DEVICE_DATA_RECONCILE_SCHEDULE },
      expect.objectContaining({ name: DEVICE_DATA_RECONCILE_JOB }),
    );
  });

  it('configures retries so a tick failed during the startup race re-queues for an enabled instance', async () => {
    const { module, upsertJobScheduler } = buildModule();

    await module.onModuleInit();

    const [, , template] = upsertJobScheduler.mock.calls[0];
    expect(template.opts.attempts).toBeGreaterThan(1);
    expect(template.opts.backoff).toBeDefined();
  });

  it('skips scheduler registration entirely when disabled (never removes the shared scheduler)', async () => {
    const { module, upsertJobScheduler, removeJobScheduler } = buildModule('false');

    await module.onModuleInit();

    expect(removeJobScheduler).not.toHaveBeenCalled();
    expect(upsertJobScheduler).not.toHaveBeenCalled();
  });

  it('backfills missing data atoms on startup even when the teardown sweep is disabled', async () => {
    const { module, backfill } = buildModule('false');

    await module.onModuleInit();

    expect(backfill).toHaveBeenCalledTimes(1);
  });

  it('enqueues the one-shot live OS republish only when it claims the marker', async () => {
    const first = buildModule(undefined, 'OK');
    await first.module.onModuleInit();

    expect(first.redisSet).toHaveBeenCalledWith(LIVE_OS_REPUBLISH_ALL_MARKER, expect.any(String), 'NX');
    expect(first.liveOsAdd).toHaveBeenCalledWith(LIVE_OS_REPUBLISH_ALL_JOB, {}, expect.any(Object));

    const later = buildModule(undefined, null);
    await later.module.onModuleInit();

    expect(later.liveOsAdd).not.toHaveBeenCalled();
  });

  it('releases the marker when the one-shot republish fails to enqueue', async () => {
    const built = buildModule(undefined, 'OK');
    built.liveOsAdd.mockRejectedValueOnce(new Error('queue unavailable'));

    await expect(built.module.onModuleInit()).rejects.toThrow('queue unavailable');
    expect(built.redisDel).toHaveBeenCalledWith(LIVE_OS_REPUBLISH_ALL_MARKER);
  });
});
