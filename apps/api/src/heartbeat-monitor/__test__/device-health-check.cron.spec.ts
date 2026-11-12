import type { ConfigService } from '@nestjs/config';
import { DeviceRole } from '@repo/database';
import type { Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DeviceContext, DeviceContextService } from '../../brokkr-bridge/device-context.service';
import type { BridgeQueueService } from '../../brokkr-bridge/queue/bridge-queue.service';
import type { LoggerService } from '../../logger/logger.service';
import type { PrismaClient } from '../../prisma/prisma.client';
import { DeviceHealthCheckCron } from '../device-health-check.cron';

const JOB = {} as Job;

const CTX: DeviceContext = {
  bmcIp: '10.0.0.1',
  credentials: { bmc_user: 'admin', bmc_pass: 'secret' },
} as unknown as DeviceContext;

function buildCron(opts?: {
  devices?: Array<{ id: string; zoneId: string | null; networkType: unknown; interfaces: unknown[] }>;
  enqueueRejectsFor?: string;
  resolveRejectsFor?: string;
  enabled?: string;
  unenrolledZones?: string[];
}) {
  const devices = opts?.devices ?? [{ id: 'dev-1', zoneId: 'zone-1', networkType: 'STANDARD', interfaces: [] }];

  const findMany = vi.fn().mockResolvedValue(devices);
  const prisma = { device: { findMany } } as unknown as PrismaClient;

  const enqueueSagaJob = vi.fn(
    async (_zone: string, _saga: string, _plan: string, _payload: unknown, deviceId: string) => {
      if (opts?.enqueueRejectsFor === deviceId) throw new Error('enqueue failed');
    },
  );
  const isZoneEnrolled = vi.fn(async (zoneId: string) => !opts?.unenrolledZones?.includes(zoneId));
  const bridgeQueueService = { enqueueSagaJob, isZoneEnrolled } as unknown as BridgeQueueService;

  const resolveFromDevice = vi.fn(async (device: { id: string }) => {
    if (opts?.resolveRejectsFor === device.id) throw new Error('no creds');
    return CTX;
  });
  const deviceContext = { resolveFromDevice } as unknown as DeviceContextService;

  const configService = { get: vi.fn().mockReturnValue(opts?.enabled) } as unknown as ConfigService;

  const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() } as unknown as LoggerService;

  const cron = new DeviceHealthCheckCron(prisma, bridgeQueueService, deviceContext, configService, logger);

  const pause = vi.fn(async () => {});
  (cron as unknown as { _worker: { pause: typeof pause } })._worker = { pause };

  return { cron, findMany, enqueueSagaJob, resolveFromDevice, logger, pause };
}

describe('DeviceHealthCheckCron.process', () => {
  beforeEach(() => vi.clearAllMocks());

  it('scans and enqueues per tick', async () => {
    const { cron, findMany, enqueueSagaJob } = buildCron({ enabled: 'true' });

    await cron.process(JOB);

    expect(findMany).toHaveBeenCalledOnce();
    expect(enqueueSagaJob).toHaveBeenCalledOnce();
  });

  it('scans only Server-role devices', async () => {
    const { cron, findMany } = buildCron({ enabled: 'true' });

    await cron.process(JOB);

    expect(findMany.mock.calls[0][0].where.role).toEqual({ in: [DeviceRole.Server] });
  });

  it('does nothing when the flag is unset (disabled by default)', async () => {
    const { cron, findMany, enqueueSagaJob } = buildCron();

    await expect(cron.process(JOB)).rejects.toThrow();
    expect(findMany).not.toHaveBeenCalled();
    expect(enqueueSagaJob).not.toHaveBeenCalled();
  });

  it('runs when DEVICE_HEALTH_CHECK_ENABLED is true', async () => {
    const { cron, findMany } = buildCron({ enabled: 'true' });

    await cron.process(JOB);

    expect(findMany).toHaveBeenCalledOnce();
  });

  it('throws without scanning when disabled so the tick fails instead of being silently acked', async () => {
    const { cron, findMany, enqueueSagaJob } = buildCron({ enabled: 'false' });

    await expect(cron.process(JOB)).rejects.toThrow();
    expect(findMany).not.toHaveBeenCalled();
    expect(enqueueSagaJob).not.toHaveBeenCalled();
  });

  it('rethrows a top-level failure so the tick is marked failed', async () => {
    const { cron, findMany } = buildCron({ enabled: 'true' });
    findMany.mockRejectedValueOnce(new Error('db down'));

    await expect(cron.process(JOB)).rejects.toThrow('db down');
  });

  it('pauses the worker on bootstrap when disabled', async () => {
    const { cron, pause } = buildCron({ enabled: 'false' });

    await cron.onApplicationBootstrap();

    expect(pause).toHaveBeenCalledOnce();
  });

  it('does not pause the worker on bootstrap when enabled', async () => {
    const { cron, pause } = buildCron({ enabled: 'true' });

    await cron.onApplicationBootstrap();

    expect(pause).not.toHaveBeenCalled();
  });

  it('skips a device whose context cannot be resolved', async () => {
    const { cron, enqueueSagaJob } = buildCron({
      enabled: 'true',
      devices: [
        { id: 'dev-1', zoneId: 'zone-1', networkType: 'STANDARD', interfaces: [] },
        { id: 'dev-2', zoneId: 'zone-1', networkType: 'STANDARD', interfaces: [] },
      ],
      resolveRejectsFor: 'dev-1',
    });

    await cron.process(JOB);

    expect(enqueueSagaJob).toHaveBeenCalledOnce();
  });

  it('logs a warning when an enqueue fails (AC1)', async () => {
    const { cron, logger } = buildCron({ enabled: 'true', enqueueRejectsFor: 'dev-1' });

    await cron.process(JOB);

    expect(logger.warn).toHaveBeenCalledOnce();
  });

  // Un-enrolled zones can't receive sealed transport; sweeping them would
  // throw ZoneNotEnrolledError per device. Skip the whole zone with one warn.
  it('skips an un-enrolled zone with a single warn and keeps sweeping enrolled zones', async () => {
    const { cron, enqueueSagaJob, logger } = buildCron({
      enabled: 'true',
      devices: [
        { id: 'dev-1', zoneId: 'zone-1', networkType: 'STANDARD', interfaces: [] },
        { id: 'dev-2', zoneId: 'zone-1', networkType: 'STANDARD', interfaces: [] },
        { id: 'dev-3', zoneId: 'zone-2', networkType: 'STANDARD', interfaces: [] },
      ],
      unenrolledZones: ['zone-1'],
    });

    await cron.process(JOB);

    expect(enqueueSagaJob).toHaveBeenCalledOnce();
    expect(enqueueSagaJob.mock.calls[0][0]).toBe('zone-2');
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith(
      'Skipping 2 devices in zone zone-1: zone not enrolled for sealed transport',
    );
  });
});
