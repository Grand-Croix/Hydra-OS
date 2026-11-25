import { Test, type TestingModule } from '@nestjs/testing';
import { REDIS_CLIENT } from 'src/common/redis';
import { pendingSanitizationReports } from 'src/common/redis/redis-keys';
import { PrismaClient } from 'src/prisma/prisma.client';
import type { SanitizationReport } from 'src/zctrl/types/queue.types';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SanitizationReportService } from '../sanitization-report.service';

const DEVICE_ID = '550e8400-e29b-41d4-a716-446655440000';
const SERVER_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const DEVICE_WITH_SERVER = { id: DEVICE_ID, server: { id: SERVER_ID } };
const DEVICE_WITHOUT_SERVER = { id: DEVICE_ID, server: null };
const PENDING_KEY = pendingSanitizationReports(DEVICE_ID);

// in-memory stand-in for the hash commands the service uses
function makeRedis() {
  const hashes = new Map<string, Map<string, string>>();
  const hash = (key: string) => {
    const existing = hashes.get(key);
    if (existing) return existing;
    const created = new Map<string, string>();
    hashes.set(key, created);
    return created;
  };
  return {
    hashes,
    hset: vi.fn(async (key: string, field: string, value: string) => {
      hash(key).set(field, value);
      return 1;
    }),
    hsetnx: vi.fn(async (key: string, field: string, value: string) => {
      if (hash(key).has(field)) return 0;
      hash(key).set(field, value);
      return 1;
    }),
    hgetall: vi.fn(async (key: string) => Object.fromEntries(hash(key))),
    hdel: vi.fn(async (key: string, field: string) => (hash(key).delete(field) ? 1 : 0)),
    expire: vi.fn(async () => 1),
  };
}

function makeReport(overrides: Partial<SanitizationReport> = {}): SanitizationReport {
  return {
    version: '1.0',
    standards_reference: ['NIST SP 800-88r2'],
    job_id: 'job-123',
    mode: 'full',
    started_at: '2026-06-21T00:00:00.000Z',
    completed_at: '2026-06-21T00:01:00.000Z',
    duration_seconds: 12.5,
    overall_result: 'pass',
    tool: { name: 'nwipe', version: '0.36' },
    holder_teardown: {},
    disks: [],
    preserved_disks: [],
    skipped_disks: [],
    ...overrides,
  };
}

describe('SanitizationReportService', () => {
  let service: SanitizationReportService;
  let prisma: { device: { findUnique: Mock }; sanitizationReport: { upsert: Mock } };
  let redis: ReturnType<typeof makeRedis>;
  let mockLogger: { log: Mock; warn: Mock; error: Mock; debug: Mock; verbose: Mock; setContext: Mock };

  beforeEach(async () => {
    prisma = { device: { findUnique: vi.fn() }, sanitizationReport: { upsert: vi.fn() } };
    redis = makeRedis();
    mockLogger = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
      setContext: vi.fn().mockReturnThis(),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SanitizationReportService,
        { provide: PrismaClient, useValue: prisma },
        { provide: REDIS_CLIENT, useValue: redis },
        { provide: 'LoggerService', useValue: mockLogger },
      ],
    }).compile();
    service = module.get(SanitizationReportService);
  });

  it('skips persistence (no throw) when the device does not exist', async () => {
    prisma.device.findUnique.mockResolvedValue(null);
    await expect(service.createFromStepResult(DEVICE_ID, 'deprovision', makeReport())).resolves.toBeUndefined();
    expect(prisma.sanitizationReport.upsert).not.toHaveBeenCalled();
    expect(mockLogger.warn).toHaveBeenCalled();
  });

  it("stores the report against the device's Server, not the Device", async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'deprovision', makeReport());
    expect(prisma.device.findUnique).toHaveBeenCalledWith({
      where: { id: DEVICE_ID, deletedAt: null },
      select: { id: true, server: { select: { id: true } } },
    });
    const { create } = prisma.sanitizationReport.upsert.mock.calls[0][0];
    expect(create.serverId).toBe(SERVER_ID);
    expect(create).not.toHaveProperty('deviceId');
  });

  it('holds the report (no upsert, no throw) when the device has no Server row yet', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITHOUT_SERVER);
    await expect(
      service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'job-9' }), 'plan-9'),
    ).resolves.toBeUndefined();
    expect(prisma.sanitizationReport.upsert).not.toHaveBeenCalled();
    expect(redis.hashes.get(PENDING_KEY)?.has('job-9')).toBe(true);
    expect(redis.expire).toHaveBeenCalledWith(PENDING_KEY, expect.any(Number));
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/device 550e8400-e29b-41d4-a716-446655440000 has a Server row.*commission.*job-9/),
      'plan-9',
    );
  });

  it('persists a first-commission report held before qualify created the Server row', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITHOUT_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'job-c' }), 'plan-c');

    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.persistPending(DEVICE_ID);

    expect(prisma.sanitizationReport.upsert).toHaveBeenCalledTimes(1);
    const arg = prisma.sanitizationReport.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ serverId_jobId: { serverId: SERVER_ID, jobId: 'job-c' } });
    expect(arg.create).toMatchObject({ serverId: SERVER_ID, actionType: 'commission', mode: 'full', result: 'pass' });
    expect(redis.hashes.get(PENDING_KEY)?.size).toBe(0);
  });

  it('flushes a held report when a later report arrives for a device whose row a non-qualify path created', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITHOUT_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'job-held' }), 'plan-held');
    expect(prisma.sanitizationReport.upsert).not.toHaveBeenCalled();

    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'job-later' }), 'plan-later');

    const jobIds = prisma.sanitizationReport.upsert.mock.calls.map(([arg]) => arg.where.serverId_jobId.jobId);
    expect(jobIds).toEqual(['job-later', 'job-held']);
    expect(redis.hashes.get(PENDING_KEY)?.size).toBe(0);
  });

  it('keeps a held pass when a later fail arrives for the same job', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITHOUT_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'j', overall_result: 'pass' }));
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'j', overall_result: 'fail' }));

    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.persistPending(DEVICE_ID);

    expect(prisma.sanitizationReport.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.sanitizationReport.upsert.mock.calls[0][0].create.result).toBe('pass');
  });

  it('persists at once when the Server row appears between the lookup and the hold', async () => {
    prisma.device.findUnique.mockResolvedValueOnce(DEVICE_WITHOUT_SERVER).mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'race' }));
    expect(prisma.sanitizationReport.upsert).toHaveBeenCalledTimes(1);
    expect(redis.hashes.get(PENDING_KEY)?.size).toBe(0);
  });

  it('leaves held reports in place while the device still has no Server row', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITHOUT_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'commission', makeReport({ job_id: 'wait' }));
    await service.persistPending(DEVICE_ID);
    expect(prisma.sanitizationReport.upsert).not.toHaveBeenCalled();
    expect(redis.hashes.get(PENDING_KEY)?.has('wait')).toBe(true);
  });

  it('discards an unreadable held entry without persisting it', async () => {
    redis.hashes.set(PENDING_KEY, new Map([['bad', '{not json']]));
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.persistPending(DEVICE_ID);
    expect(prisma.sanitizationReport.upsert).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('job=bad'));
    expect(redis.hashes.get(PENDING_KEY)?.size).toBe(0);
  });

  it('skips the device lookup when nothing is held', async () => {
    await service.persistPending(DEVICE_ID);
    expect(prisma.device.findUnique).not.toHaveBeenCalled();
  });

  it('a duplicate (server, job) upserts the same key; a later fail cannot overwrite the stored row', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'provision', makeReport({ job_id: 'dup', overall_result: 'pass' }));
    await service.createFromStepResult(DEVICE_ID, 'provision', makeReport({ job_id: 'dup', overall_result: 'fail' }));
    const [first, second] = prisma.sanitizationReport.upsert.mock.calls.map((call) => call[0]);
    const key = { serverId_jobId: { serverId: SERVER_ID, jobId: 'dup' } };
    expect(first.where).toEqual(key);
    expect(second.where).toEqual(key);
    expect(second.update).toEqual({});
  });

  it('upserts keyed on (serverId, jobId); a failed verdict leaves a no-op update', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(
      DEVICE_ID,
      'commission',
      makeReport({ job_id: 'job-xyz', overall_result: 'fail' }),
    );
    expect(prisma.sanitizationReport.upsert).toHaveBeenCalledTimes(1);
    const arg = prisma.sanitizationReport.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ serverId_jobId: { serverId: SERVER_ID, jobId: 'job-xyz' } });
    expect(arg.update).toEqual({});
    expect(arg.create.actionType).toBe('commission');
    expect(arg.create.result).toBe('fail');
  });

  it('a passing retry supersedes an earlier fail row under the same jobId', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(
      DEVICE_ID,
      'commission',
      makeReport({ job_id: 'job-xyz', overall_result: 'pass' }),
    );
    const arg = prisma.sanitizationReport.upsert.mock.calls[0][0];
    expect(arg.update.result).toBe('pass');
    expect(arg.update).toEqual(arg.create);
  });

  it('coerces string timestamps to Date and preserves fractional duration', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'provision', makeReport({ duration_seconds: 12.5 }));
    const create = prisma.sanitizationReport.upsert.mock.calls[0][0].create;
    expect(create.startedAt).toBeInstanceOf(Date);
    expect(create.completedAt).toBeInstanceOf(Date);
    expect(create.duration).toBe(12.5);
  });

  it('persists with a synthesized capture time when timestamps are unparseable (audit must not drop)', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'provision', makeReport({ started_at: 'not-a-date' }));
    expect(prisma.sanitizationReport.upsert).toHaveBeenCalledTimes(1);
    const create = prisma.sanitizationReport.upsert.mock.calls[0][0].create;
    expect(create.startedAt).toBeInstanceOf(Date);
    expect(Number.isNaN(create.startedAt.getTime())).toBe(false);
  });

  it('persists the zone-controller tolerant failure shape with fail-closed fallbacks', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(
      DEVICE_ID,
      'deprovision',
      { mode: 'full', overall_result: 'fail' } as SanitizationReport,
      'plan-77',
    );
    expect(prisma.sanitizationReport.upsert).toHaveBeenCalledTimes(1);
    const arg = prisma.sanitizationReport.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ serverId_jobId: { serverId: SERVER_ID, jobId: 'plan-77' } });
    expect(arg.create.result).toBe('fail');
    expect(arg.create.mode).toBe('full');
    expect(arg.create.duration).toBe(0);
    expect(arg.create.startedAt).toBeInstanceOf(Date);
    expect(arg.update).toEqual({});
  });

  it('synthesizes overall_result=fail when the verdict is missing entirely', async () => {
    prisma.device.findUnique.mockResolvedValue(DEVICE_WITH_SERVER);
    await service.createFromStepResult(DEVICE_ID, 'provision', { job_id: 'only' } as SanitizationReport);
    const create = prisma.sanitizationReport.upsert.mock.calls[0][0].create;
    expect(create.result).toBe('fail');
    expect(create.jobId).toBe('only');
  });
});
