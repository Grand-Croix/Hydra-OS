import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { ServerLifecycleStatus } from '@repo/database';
import { REDIS_CLIENT } from 'src/common/redis';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { QualifyOrchestrationService } from '../qualify-orchestration.service';
import { QualifyPhoneHomeSweeper } from '../qualify-phone-home.sweeper';

const DEVICE_ID = '550e8400-e29b-41d4-a716-446655440099';
const OTHER_DEVICE_ID = '550e8400-e29b-41d4-a716-446655440100';
const ZONE_ID = 'zone-1';
const PLAN_ID = 'plan-provision-1';
const NOW = new Date('2026-09-23T22:00:00.000Z');
const BUDGET_MS = 1_800_000;
const DETAIL = 'The installed OS never phoned home within 30m 0s';
const REASON = `ONB-02 ${DETAIL}`;

function planWithPhoneHome(step: Record<string, unknown>): string {
  return JSON.stringify({
    plan_id: PLAN_ID,
    steps: [
      { step_name: 'deploy_os', status: 'complete', started_at: 1, completed_at: 2, error: null, result: null },
      { step_name: 'phone_home', operation: 'Wait for phone home', error: null, result: null, ...step },
    ],
  });
}

describe('QualifyPhoneHomeSweeper', () => {
  let findMany: Mock;
  let redisGet: Mock;
  let handleQualifyFailure: Mock;
  let setPhoneHomeFailed: Mock;
  let configGet: Mock;
  let logger: { log: Mock; warn: Mock; error: Mock; debug: Mock; verbose: Mock; setContext: Mock };

  async function buildSweeper(): Promise<QualifyPhoneHomeSweeper> {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        QualifyPhoneHomeSweeper,
        { provide: PrismaClient, useValue: { device: { findMany } } },
        {
          provide: QualifyOrchestrationService,
          useValue: { phoneHomeBudgetMs: () => BUDGET_MS, handleQualifyFailure, setPhoneHomeFailed },
        },
        { provide: ConfigService, useValue: { get: configGet } },
        { provide: REDIS_CLIENT, useValue: { get: redisGet } },
        { provide: `LoggerService${QualifyPhoneHomeSweeper.name}`, useValue: logger },
      ],
    }).compile();
    return module.get(QualifyPhoneHomeSweeper);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    findMany = vi.fn().mockResolvedValue([{ id: DEVICE_ID, zoneId: ZONE_ID, lastJobId: PLAN_ID }]);
    redisGet = vi.fn().mockResolvedValue(null);
    handleQualifyFailure = vi.fn().mockResolvedValue(undefined);
    setPhoneHomeFailed = vi.fn().mockResolvedValue(true);
    configGet = vi.fn().mockReturnValue(undefined);
    logger = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
      setContext: vi.fn().mockReturnThis(),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('looks only at live qualify devices that are still provisioning', async () => {
    const sweeper = await buildSweeper();

    await sweeper.handleCron();

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        role: null,
        deletedAt: null,
        zoneId: { not: null },
        lastJobId: { not: null },
        server: { lifecycleStatus: ServerLifecycleStatus.PROVISIONING },
      },
      select: { id: true, zoneId: true, lastJobId: true },
    });
    expect(redisGet).toHaveBeenCalledExactlyOnceWith(`${ZONE_ID}:bridge:jobs:plan:${PLAN_ID}`);
  });

  it('fails a device whose running phone_home step is past its deadline with ONB-02', async () => {
    redisGet.mockResolvedValue(
      planWithPhoneHome({
        status: 'running',
        started_at: 1,
        result: { deadline_at_ms: NOW.getTime() - 1, budget_ms: BUDGET_MS },
      }),
    );
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(1);

    expect(handleQualifyFailure).toHaveBeenCalledExactlyOnceWith(DEVICE_ID, REASON);
    expect(setPhoneHomeFailed).toHaveBeenCalledExactlyOnceWith(DEVICE_ID, PLAN_ID, REASON, {
      deadline_at_ms: NOW.getTime() - 1,
      budget_ms: BUDGET_MS,
      reason: { code: 'ONB-02', stage: null, detail: DETAIL },
    });
    expect(setPhoneHomeFailed.mock.invocationCallOrder[0]).toBeLessThan(
      handleQualifyFailure.mock.invocationCallOrder[0],
    );
  });

  it('leaves the device alone when its step settled between the read and the write', async () => {
    redisGet.mockResolvedValue(
      planWithPhoneHome({
        status: 'running',
        started_at: 1,
        result: { deadline_at_ms: NOW.getTime() - 1, budget_ms: BUDGET_MS },
      }),
    );
    setPhoneHomeFailed.mockResolvedValue(false);
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(setPhoneHomeFailed).toHaveBeenCalledOnce();
    expect(handleQualifyFailure).not.toHaveBeenCalled();
  });

  it('fails the device again when an earlier sweep marked the step and stopped', async () => {
    redisGet.mockResolvedValue(planWithPhoneHome({ status: 'failed', started_at: 1, completed_at: 2, error: REASON }));
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(1);

    expect(handleQualifyFailure).toHaveBeenCalledExactlyOnceWith(DEVICE_ID, REASON);
    expect(setPhoneHomeFailed).not.toHaveBeenCalled();
  });

  it('leaves a step another writer failed alone', async () => {
    redisGet.mockResolvedValue(
      planWithPhoneHome({ status: 'failed', started_at: 1, completed_at: 2, error: 'Provision saga failed' }),
    );
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(handleQualifyFailure).not.toHaveBeenCalled();
    expect(setPhoneHomeFailed).not.toHaveBeenCalled();
  });

  it('leaves a running step alone before its deadline', async () => {
    redisGet.mockResolvedValue(
      planWithPhoneHome({
        status: 'running',
        started_at: 1,
        result: { deadline_at_ms: NOW.getTime() + 1, budget_ms: BUDGET_MS },
      }),
    );
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(handleQualifyFailure).not.toHaveBeenCalled();
    expect(setPhoneHomeFailed).not.toHaveBeenCalled();
  });

  it('leaves a completed step alone even past its deadline', async () => {
    redisGet.mockResolvedValue(
      planWithPhoneHome({
        status: 'complete',
        started_at: 1,
        completed_at: 2,
        result: { deadline_at_ms: NOW.getTime() - 60_000, budget_ms: BUDGET_MS },
      }),
    );
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(handleQualifyFailure).not.toHaveBeenCalled();
    expect(setPhoneHomeFailed).not.toHaveBeenCalled();
  });

  it('measures a step without a published deadline from its start', async () => {
    redisGet.mockResolvedValue(
      planWithPhoneHome({ status: 'running', started_at: (NOW.getTime() - BUDGET_MS - 1_000) / 1000 }),
    );
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(1);

    expect(handleQualifyFailure).toHaveBeenCalledExactlyOnceWith(DEVICE_ID, REASON);
    expect(setPhoneHomeFailed).toHaveBeenCalledExactlyOnceWith(DEVICE_ID, PLAN_ID, REASON, {
      deadline_at_ms: NOW.getTime() - 1_000,
      budget_ms: BUDGET_MS,
      reason: { code: 'ONB-02', stage: null, detail: DETAIL },
    });
  });

  it('leaves a step without a published deadline alone while its start is within the budget', async () => {
    redisGet.mockResolvedValue(planWithPhoneHome({ status: 'running', started_at: NOW.getTime() / 1000 - 60 }));
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(handleQualifyFailure).not.toHaveBeenCalled();
  });

  it('skips a device whose plan is gone', async () => {
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(handleQualifyFailure).not.toHaveBeenCalled();
    expect(setPhoneHomeFailed).not.toHaveBeenCalled();
  });

  it('skips a device whose plan is not JSON and names the plan in the warning', async () => {
    redisGet.mockResolvedValue('{"plan_id": "plan-provision-1", "steps": [');
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(0);

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(`Malformed saga plan JSON for ${PLAN_ID} in zone ${ZONE_ID}`);
    expect(logger.error).not.toHaveBeenCalled();
    expect(handleQualifyFailure).not.toHaveBeenCalled();
    expect(setPhoneHomeFailed).not.toHaveBeenCalled();
  });

  it('keeps sweeping after one device errors', async () => {
    findMany.mockResolvedValue([
      { id: OTHER_DEVICE_ID, zoneId: ZONE_ID, lastJobId: 'plan-broken' },
      { id: DEVICE_ID, zoneId: ZONE_ID, lastJobId: PLAN_ID },
    ]);
    redisGet.mockRejectedValueOnce(new Error('redis down')).mockResolvedValueOnce(
      planWithPhoneHome({
        status: 'running',
        started_at: 1,
        result: { deadline_at_ms: NOW.getTime() - 1, budget_ms: BUDGET_MS },
      }),
    );
    const sweeper = await buildSweeper();

    await expect(sweeper.sweep()).resolves.toBe(1);

    expect(logger.error).toHaveBeenCalledWith(
      `Qualify phone-home sweep failed for device ${OTHER_DEVICE_ID}: redis down`,
    );
    expect(handleQualifyFailure).toHaveBeenCalledExactlyOnceWith(DEVICE_ID, REASON);
  });

  it('does nothing on an instance with the sweep disabled', async () => {
    configGet.mockImplementation((name: string) => (name === 'QUALIFY_PHONE_HOME_SWEEP_ENABLED' ? 'false' : undefined));
    const sweeper = await buildSweeper();

    await sweeper.handleCron();

    expect(findMany).not.toHaveBeenCalled();
  });

  it('stops at the next tick when the sweep is disabled at runtime', async () => {
    const sweeper = await buildSweeper();

    await sweeper.handleCron();
    expect(findMany).toHaveBeenCalledOnce();

    configGet.mockImplementation((name: string) => (name === 'QUALIFY_PHONE_HOME_SWEEP_ENABLED' ? 'false' : undefined));
    await sweeper.handleCron();

    expect(findMany).toHaveBeenCalledOnce();
  });
});
