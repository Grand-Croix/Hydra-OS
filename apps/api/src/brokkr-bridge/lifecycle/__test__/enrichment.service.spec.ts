import { Test, TestingModule } from '@nestjs/testing';
import { DeviceSecretKind, DeviceSecretPurpose, JobType } from '@repo/database';
import { SecretStorageUnavailableError, type SealedSecretEnvelope } from 'src/device-secret/device-secret.service';
import { LifecycleService } from 'src/lifecycle/lifecycle.service';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { LiveOsReader } from '../../device-record/live-os.reader';
import { BridgeQueueService } from '../../queue/bridge-queue.service';
import { BridgeEnrichmentService } from '../enrichment.service';

const ZONE_ID = '550e8400-e29b-41d4-a716-446655440000';
const LIFECYCLE_JOB_ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const BMC_IP = '10.0.0.5';

const SEALED_BMC: SealedSecretEnvelope = {
  zoneId: ZONE_ID,
  zoneKeyId: 'zone-enrollment-1',
  deviceId: LIFECYCLE_JOB_ID,
  purpose: DeviceSecretPurpose.BMC,
  kind: DeviceSecretKind.USER,
  keyGen: 1,
  ephPub: 'ZXBoZW1lcmFsLXB1Yg==',
  ciphertext: 'c2VhbGVkLWJtYy1ibG9i',
  tag: 'dGFn',
};

describe('BridgeEnrichmentService', () => {
  let service: BridgeEnrichmentService;
  let mockEnqueueSagaJob: Mock;
  let mockRunSystem: Mock;
  let mockForZone: Mock;
  let seal: Mock;

  beforeEach(async () => {
    mockEnqueueSagaJob = vi.fn().mockResolvedValue({ id: 'bullmq-job-1' });
    mockRunSystem = vi.fn(async (params: { dispatch: (jobId: string) => Promise<void> }) => {
      await params.dispatch(LIFECYCLE_JOB_ID);
      return { data: { id: LIFECYCLE_JOB_ID } };
    });
    mockForZone = vi.fn().mockResolvedValue({ slug: 'brokkr-live-light', source: 'zone' });
    seal = vi.fn().mockResolvedValue(SEALED_BMC);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BridgeEnrichmentService,
        { provide: BridgeQueueService, useValue: { enqueueSagaJob: mockEnqueueSagaJob } },
        { provide: LifecycleService, useValue: { runSystem: mockRunSystem } },
        { provide: LiveOsReader, useValue: { forZone: mockForZone } },
        {
          provide: `LoggerService${BridgeEnrichmentService.name}`,
          useValue: {
            log: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
            debug: vi.fn(),
            verbose: vi.fn(),
            setContext: vi.fn().mockReturnThis(),
          },
        },
      ],
    }).compile();

    service = module.get(BridgeEnrichmentService);
  });

  afterEach(() => vi.clearAllMocks());

  it('records an enrichment lifecycle job for the zone with no device', async () => {
    await service.startEnrichment(ZONE_ID, BMC_IP, seal);

    expect(mockRunSystem).toHaveBeenCalledOnce();
    expect(mockRunSystem).toHaveBeenCalledWith(
      expect.objectContaining({ jobType: JobType.Enrichment, deviceId: null, zoneId: ZONE_ID, source: 'manual' }),
    );
  });

  it('dispatches the enrich_via_pxe saga under the lifecycle job id with the zone id in the bullmq slot', async () => {
    await service.startEnrichment(ZONE_ID, BMC_IP, seal);

    expect(mockEnqueueSagaJob).toHaveBeenCalledOnce();
    const [zoneId, sagaName, planId, , bullmqDeviceKey] = mockEnqueueSagaJob.mock.calls[0];
    expect(zoneId).toBe(ZONE_ID);
    expect(sagaName).toBe('enrich_via_pxe');
    expect(planId).toBe(LIFECYCLE_JOB_ID);
    expect(bullmqDeviceKey).toBe(ZONE_ID);
  });

  it('seals the bmc secret under the lifecycle job id and builds the payload the bridge consumes', async () => {
    await service.startEnrichment(ZONE_ID, BMC_IP, seal);

    expect(seal).toHaveBeenCalledExactlyOnceWith(LIFECYCLE_JOB_ID);
    const [, , , payload] = mockEnqueueSagaJob.mock.calls[0];
    expect(payload).toEqual({
      bmc_ip: BMC_IP,
      device_id: LIFECYCLE_JOB_ID,
      secrets: { bmc: SEALED_BMC },
      command: 'reliable_boot',
      boot_device: 'pxe',
      live_os: 'brokkr-live-light',
    });
  });

  it('sends the chosen live OS over the zone live OS', async () => {
    await service.startEnrichment(ZONE_ID, BMC_IP, seal, 'brokkr-live');

    expect(mockEnqueueSagaJob.mock.calls[0]?.[3]).toMatchObject({ live_os: 'brokkr-live' });
    expect(mockForZone).not.toHaveBeenCalled();
  });

  it('sends the zone live OS without a choice', async () => {
    await service.startEnrichment(ZONE_ID, BMC_IP, seal);

    expect(mockForZone).toHaveBeenCalledExactlyOnceWith(ZONE_ID);
    expect(mockEnqueueSagaJob.mock.calls[0]?.[3]).toMatchObject({ live_os: 'brokkr-live-light' });
  });

  it('returns the lifecycle job id as the plan id', async () => {
    await expect(service.startEnrichment(ZONE_ID, BMC_IP, seal)).resolves.toEqual({
      success: true,
      planId: LIFECYCLE_JOB_ID,
    });
  });

  it('does not enqueue when the lifecycle job cannot be recorded', async () => {
    mockRunSystem.mockRejectedValueOnce(new Error('db down'));

    await expect(service.startEnrichment(ZONE_ID, BMC_IP, seal)).rejects.toThrow('db down');

    expect(seal).not.toHaveBeenCalled();
    expect(mockEnqueueSagaJob).not.toHaveBeenCalled();
  });

  it('raises a seal failure out of the dispatch without enqueueing', async () => {
    seal.mockRejectedValueOnce(new SecretStorageUnavailableError('zone not enrolled'));

    await expect(service.startEnrichment(ZONE_ID, BMC_IP, seal)).rejects.toBeInstanceOf(
      SecretStorageUnavailableError,
    );

    expect(mockEnqueueSagaJob).not.toHaveBeenCalled();
  });
});
