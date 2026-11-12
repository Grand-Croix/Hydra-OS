import { Test, TestingModule } from '@nestjs/testing';
import { JobStatus, JobType, ServerLifecycleStatus } from '@repo/database';
import { DeviceTelemetrySync, LifecycleJobRecord } from '@repo/lifecycle';
import { createDeviceTelemetrySyncMock } from '@repo/lifecycle/testing';
import { SAGA_PLAN_STEP_NAME } from '@repo/utils';
import { REDIS_CLIENT, REDIS_CONFIG } from 'src/common/redis';
import { SealedEnvelopeService } from 'src/crypto/sealed-envelope.service';
import { DeviceSecretAuditService } from 'src/device-secret/device-secret-audit.service';
import { DeviceTestRunsService } from 'src/device-test-runs/device-test-runs.service';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';
import { currentTransitionCause, type TransitionCause } from 'src/devices/device-status-effects/transition-cause';
import { RedisPubSubService } from 'src/events/redis-pubsub.service';
import { LifecycleInboundService } from 'src/lifecycle/inbound/lifecycle-inbound.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { SanitizationReportService } from 'src/sanitization-reports/sanitization-report.service';
import { ZoneCryptoConfig } from 'src/zone-crypto/zone-crypto.config';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { DeviceRecordPublisher } from '../../device-record/device-record-publisher.service';
import { DiscoveryIngressService } from '../../discovery/discovery-ingress.service';
import { JobLogWriterService } from '../../job-logs/job-log-writer.service';
import { BridgeNetworkScanService } from '../../lifecycle/network-scan.service';
import { QualifyOrchestrationService } from '../../lifecycle/qualify-orchestration.service';
import { RenderRequestDispatcher } from '../../render-request/render-request-dispatcher.service';
import { BridgeResultsConsumer } from '../bridge-results.consumer';

const DEVICE_UUID = '550e8400-e29b-41d4-a716-446655440042';
/** In production plan_id = Job.id = device UUID. */
const PLAN = DEVICE_UUID;
const ZONE = 'zone-uuid-1';
const BRIDGE_PLAN = 'bridge-minted-plan-id';

function makeStepResultJob(overrides: Record<string, unknown> = {}) {
  return {
    name: 'job.result',
    data: {
      plan_id: PLAN,
      step_name: 'disk_wipe',
      status: 'complete',
      device_id: DEVICE_UUID,
      zone_prefix: ZONE,
      event_type: 'stage_changed',
      action_type: 'commission',
      result: null,
      error: null,
      attempt: 0,
      metadata: null,
      timestamp: Date.now(),
      ...overrides,
    },
  };
}

function makeJobCompletedJob(overrides: Record<string, unknown> = {}) {
  return {
    name: 'job.completed',
    data: {
      plan_id: PLAN,
      device_id: DEVICE_UUID,
      zone_prefix: ZONE,
      saga_name: 'commission',
      status: 'complete',
      duration_seconds: 10,
      error: null,
      metadata: null,
      timestamp: Date.now(),
      ...overrides,
    },
  };
}

describe('BridgeResultsConsumer — Commission Job lifecycle', () => {
  let prisma: {
    device: { update: Mock; findUnique: Mock };
    server: { updateMany: Mock; createMany: Mock; findUnique: Mock; count: Mock };
    job: { findUnique: Mock; updateMany: Mock };
  };
  let sanitization: { createFromStepResult: Mock; persistPending: Mock };
  let findByIdUnscoped: ReturnType<typeof vi.spyOn>;
  let logger: { log: Mock; warn: Mock; error: Mock; debug: Mock; verbose: Mock; setContext: Mock };
  let processResult: (job: unknown) => Promise<void>;

  beforeEach(async () => {
    findByIdUnscoped = vi.spyOn(LifecycleJobRecord, 'findByIdUnscoped').mockResolvedValue(null);
    logger = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
      setContext: vi.fn().mockReturnThis(),
    };
    prisma = {
      device: {
        update: vi.fn().mockResolvedValue({}),
        findUnique: vi.fn().mockResolvedValue({ id: DEVICE_UUID }),
      },
      server: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        createMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue({ lifecycleStatus: 'FAILED' }),
        count: vi.fn().mockResolvedValue(0),
      },
      job: {
        findUnique: vi.fn().mockResolvedValue({ deviceId: DEVICE_UUID, device: { zoneId: ZONE } }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    sanitization = {
      createFromStepResult: vi.fn().mockResolvedValue(undefined),
      persistPending: vi.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: DeviceTelemetrySync,
          useValue: createDeviceTelemetrySyncMock(),
        },
        BridgeResultsConsumer,
        { provide: JobLogWriterService, useValue: { write: vi.fn().mockResolvedValue(undefined) } },
        {
          provide: SealedEnvelopeService,
          useValue: { isZoneEnrolled: vi.fn().mockResolvedValue(false), openBridgeToHub: vi.fn() },
        },
        { provide: PrismaClient, useValue: prisma },
        {
          provide: REDIS_CONFIG,
          useValue: { host: 'localhost', port: 6379, password: '', tls: false, url: '', username: '' },
        },
        { provide: REDIS_CLIENT, useValue: { set: vi.fn(), get: vi.fn(), del: vi.fn() } },
        { provide: ZoneCryptoConfig, useValue: { privateKey: null } },
        { provide: DiscoveryIngressService, useValue: { handleDiscoveryComplete: vi.fn() } },
        { provide: BridgeNetworkScanService, useValue: { storeScanResult: vi.fn() } },
        { provide: DeviceTestRunsService, useValue: { update: vi.fn() } },
        { provide: SanitizationReportService, useValue: sanitization },
        {
          provide: QualifyOrchestrationService,
          useValue: { isQualifyDevice: vi.fn().mockResolvedValue(false), handleQualifyFailure: vi.fn() },
        },
        { provide: RenderRequestDispatcher, useValue: { dispatch: vi.fn() } },
        {
          provide: DeviceTokensService,
          useValue: { revokeBrokkrLiveTokensForDevice: vi.fn().mockResolvedValue(undefined) },
        },
        { provide: RedisPubSubService, useValue: { publish: vi.fn().mockResolvedValue(undefined) } },
        {
          provide: LifecycleInboundService,
          useValue: {
            applyStepResult: vi.fn().mockResolvedValue(false),
            applyJobCompleted: vi.fn().mockResolvedValue(false),
            applyPhoneHome: vi.fn(),
          },
        },
        {
          provide: DeviceRecordPublisher,
          useValue: { writeForDevice: vi.fn().mockResolvedValue({ written: true }) },
        },
        { provide: DeviceSecretAuditService, useValue: { record: vi.fn().mockResolvedValue(undefined) } },
        { provide: 'LoggerServiceBridgeResultsConsumer', useValue: logger },
      ],
    }).compile();

    const consumer = module.get(BridgeResultsConsumer);
    processResult = (consumer as unknown as { processResult: (job: unknown) => Promise<void> }).processResult.bind(
      consumer,
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it('marks the Commission Job Completed when the wipe saga finishes', async () => {
    await processResult(makeJobCompletedJob({ saga_name: 'commission', status: 'complete' }));

    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: PLAN,
        jobType: JobType.Commission,
        status: { in: [JobStatus.Pending, JobStatus.InProgress] },
      },
      data: { status: JobStatus.Completed },
    });
  });

  it('marks the Commission Job Failed when the wipe saga fails', async () => {
    await processResult(
      makeJobCompletedJob({ saga_name: 'commission', status: 'failed', error: { message: 'bmc unreachable' } }),
    );

    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: PLAN,
        jobType: JobType.Commission,
        status: { in: [JobStatus.Pending, JobStatus.InProgress] },
      },
      data: { status: JobStatus.Failed, error: 'bmc unreachable' },
    });
  });

  it('attributes the commission FAILED status write to the plan', async () => {
    let cause: TransitionCause | null = null;
    prisma.server.updateMany.mockImplementation(async () => {
      cause = currentTransitionCause();
      return { count: 1 };
    });

    await processResult(
      makeJobCompletedJob({ saga_name: 'commission', status: 'failed', error: { message: 'bmc unreachable' } }),
    );

    expect(cause).toEqual({ jobId: PLAN });
  });

  it('marks the Commission Job Failed on the plan-level commission job_failed result', async () => {
    await processResult(
      makeStepResultJob({
        event_type: 'job_failed',
        status: 'failed',
        step_name: SAGA_PLAN_STEP_NAME,
        error: { message: 'bmc auth failed' },
      }),
    );

    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: PLAN,
        jobType: JobType.Commission,
        status: { in: [JobStatus.Pending, JobStatus.InProgress] },
      },
      data: { status: JobStatus.Failed, error: 'bmc auth failed' },
    });
  });

  it('leaves the Commission Job open on a retryable commission step failure', async () => {
    await processResult(
      makeStepResultJob({
        event_type: 'job_failed',
        status: 'failed',
        step_name: 'disk_wipe',
        error: { message: 'wipe timed out' },
      }),
    );

    expect(prisma.job.updateMany).not.toHaveBeenCalled();
  });

  it('persists the held wipe report when a post-wipe plan-level commission failure creates the FAILED server row', async () => {
    prisma.server.createMany.mockResolvedValue({ count: 1 });

    await processResult(
      makeStepResultJob({
        event_type: 'job_failed',
        status: 'failed',
        step_name: SAGA_PLAN_STEP_NAME,
        error: { message: 'collector timed out' },
      }),
    );

    expect(prisma.server.createMany).toHaveBeenCalledWith({
      data: [{ deviceId: DEVICE_UUID, lifecycleStatus: 'FAILED' }],
      skipDuplicates: true,
    });
    expect(sanitization.persistPending).toHaveBeenCalledWith(DEVICE_UUID);
  });

  it('does not look for held wipe reports when the server row already existed', async () => {
    await processResult(
      makeStepResultJob({
        event_type: 'job_failed',
        status: 'failed',
        step_name: SAGA_PLAN_STEP_NAME,
        error: { message: 'collector timed out' },
      }),
    );

    expect(prisma.server.updateMany).toHaveBeenCalled();
    expect(sanitization.persistPending).not.toHaveBeenCalled();
  });

  it('marks the Commission Job InProgress with lastCompletedStep on stage_changed complete', async () => {
    await processResult(
      makeStepResultJob({
        event_type: 'stage_changed',
        status: 'complete',
        step_name: 'disk_wipe',
      }),
    );

    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: PLAN,
        jobType: JobType.Commission,
        status: { in: [JobStatus.Pending, JobStatus.InProgress] },
      },
      data: { status: JobStatus.InProgress, lastCompletedStep: 'disk_wipe' },
    });
  });

  it('marks the Commission Job InProgress without lastCompletedStep on stage_changed running', async () => {
    await processResult(
      makeStepResultJob({
        event_type: 'stage_changed',
        status: 'running',
        step_name: 'disk_wipe',
      }),
    );

    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: PLAN,
        jobType: JobType.Commission,
        status: { in: [JobStatus.Pending, JobStatus.InProgress] },
      },
      data: { status: JobStatus.InProgress },
    });
  });

  it('does not settle the Commission Job when the plan/device gate skips', async () => {
    prisma.job.findUnique.mockRejectedValue(new Error('db down'));

    await processResult(
      makeStepResultJob({
        event_type: 'stage_changed',
        status: 'complete',
        step_name: 'disk_wipe',
      }),
    );

    expect(prisma.job.updateMany).not.toHaveBeenCalled();
  });

  it('rethrows when a terminal Commission Job settle fails', async () => {
    prisma.job.updateMany.mockRejectedValue(new Error('db down'));

    await expect(processResult(makeJobCompletedJob({ saga_name: 'commission', status: 'complete' }))).rejects.toThrow(
      'db down',
    );
  });

  it('accepts a terminal Commission Job settle no-op (already settled)', async () => {
    prisma.job.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      processResult(makeJobCompletedJob({ saga_name: 'commission', status: 'complete' })),
    ).resolves.toBeUndefined();
    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: PLAN,
        jobType: JobType.Commission,
        status: { in: [JobStatus.Pending, JobStatus.InProgress] },
      },
      data: { status: JobStatus.Completed },
    });
  });

  it('a stale failed deprovision result leaves a qualified, unacknowledged device at inventory', async () => {
    prisma.server.updateMany.mockResolvedValue({ count: 0 });
    prisma.server.count.mockResolvedValue(1);

    await processResult(makeJobCompletedJob({ saga_name: 'deprovision', status: 'failed' }));

    expect(prisma.server.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ NOT: { lifecycleStatus: 'INVENTORY', device: { role: null } } }),
      }),
    );
    expect(prisma.server.count).toHaveBeenCalledWith({
      where: {
        deviceId: DEVICE_UUID,
        device: { deletedAt: null },
        AND: [{ lifecycleStatus: 'INVENTORY', device: { role: null } }],
      },
    });
    expect(prisma.device.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: { lastJobId: PLAN } }));
  });

  it('a failed result that matched nothing still stamps lastJobId when the device is not a held qualified device', async () => {
    prisma.server.updateMany.mockResolvedValue({ count: 0 });
    prisma.server.count.mockResolvedValue(0);

    await processResult(makeJobCompletedJob({ saga_name: 'deprovision', status: 'failed' }));

    expect(prisma.device.update).toHaveBeenCalledWith(expect.objectContaining({ data: { lastJobId: PLAN } }));
  });

  it('a non-failed lifecycle write carries no qualified-device guard', async () => {
    await processResult(makeJobCompletedJob({ saga_name: 'deprovision', status: 'complete' }));

    expect(prisma.server.updateMany).toHaveBeenCalled();
    for (const [args] of prisma.server.updateMany.mock.calls) {
      expect(args.where).not.toHaveProperty('NOT');
    }
  });

  it.each(['provision', 'deprovision', 'commission'])(
    'refuses to fail a device on a %s job_failed when neither a Job nor a LifecycleJob row exists for the plan',
    async (saga) => {
      prisma.job.findUnique.mockResolvedValue(null);

      await processResult(
        makeStepResultJob({
          plan_id: BRIDGE_PLAN,
          event_type: 'job_failed',
          status: 'failed',
          action_type: saga,
          step_name: 'agent_wait',
          error: { message: 'Agent wait exceeded hard cap (3600s): no local gRPC session' },
        }),
      );

      expect(prisma.server.createMany).not.toHaveBeenCalled();
      expect(prisma.server.updateMany).not.toHaveBeenCalled();
      expect(prisma.device.update).not.toHaveBeenCalled();
      expect(prisma.job.updateMany).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('refusing to fail device'),
        undefined,
        BRIDGE_PLAN,
      );
    },
  );

  it('fails the device when only a LifecycleJob row binds the plan', async () => {
    prisma.job.findUnique.mockResolvedValue(null);
    findByIdUnscoped.mockResolvedValue({ data: { deviceId: DEVICE_UUID } });

    await processResult(
      makeStepResultJob({
        event_type: 'job_failed',
        status: 'failed',
        action_type: 'provision',
        step_name: SAGA_PLAN_STEP_NAME,
        error: { message: 'deploy failed' },
      }),
    );

    expect(prisma.server.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lifecycleStatus: ServerLifecycleStatus.FAILED } }),
    );
    expect(logger.error).not.toHaveBeenCalledWith(expect.stringContaining('refusing to fail device'), undefined, PLAN);
  });

  it('still lets an uncorrelated plan drive a non-failing lifecycle write', async () => {
    prisma.job.findUnique.mockResolvedValue(null);

    await processResult(makeJobCompletedJob({ saga_name: 'deprovision', status: 'complete' }));

    expect(prisma.device.update).toHaveBeenCalled();
  });
});
