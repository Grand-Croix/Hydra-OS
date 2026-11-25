import { Test, TestingModule } from '@nestjs/testing';
import { ServerLifecycleStatus } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { BenchmarksRepository } from '../benchmarks.repository';

const DEVICE_ID = 'device-1';
const SERVER_ID = 'server-1';
const WIPED = { serial: 'S1', wwn: 'eui.0001', result: 'pass' };

interface JobLookup {
  where: { id: { in: string[] }; deviceId?: string };
}

function reportRow(jobId: string, createdAt: string) {
  return {
    jobId,
    actionType: 'deprovision',
    result: 'pass',
    report: { disks: [WIPED] },
    createdAt: new Date(createdAt),
  };
}

describe('BenchmarksRepository.getScratchWipeEvidence', () => {
  let repository: BenchmarksRepository;
  let serverFindUnique: Mock;
  let reportFindMany: Mock;
  let deploymentFindFirst: Mock;
  let lifecycleJobFindMany: Mock;
  let jobFindMany: Mock;

  beforeEach(async () => {
    serverFindUnique = vi.fn().mockResolvedValue({ id: SERVER_ID, lifecycleStatus: ServerLifecycleStatus.INVENTORY });
    reportFindMany = vi.fn().mockResolvedValue([]);
    deploymentFindFirst = vi.fn().mockResolvedValue(null);
    lifecycleJobFindMany = vi.fn().mockResolvedValue([]);
    jobFindMany = vi.fn().mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BenchmarksRepository,
        {
          provide: PrismaClient,
          useValue: {
            server: { findUnique: serverFindUnique },
            sanitizationReport: { findMany: reportFindMany },
            deployment: { findFirst: deploymentFindFirst },
            lifecycleJob: { findMany: lifecycleJobFindMany },
            job: { findMany: jobFindMany },
          },
        },
      ],
    }).compile();

    repository = module.get(BenchmarksRepository);
  });

  it('returns null when the device has no server', async () => {
    serverFindUnique.mockResolvedValue(null);

    await expect(repository.getScratchWipeEvidence(DEVICE_ID)).resolves.toBeNull();
    expect(serverFindUnique).toHaveBeenCalledWith({
      where: { deviceId: DEVICE_ID },
      select: { id: true, lifecycleStatus: true },
    });
    expect(reportFindMany).not.toHaveBeenCalled();
  });

  it('reads the wipe reports and the newest deployment of the device server only', async () => {
    await repository.getScratchWipeEvidence(DEVICE_ID);

    expect(reportFindMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: { serverId: SERVER_ID } }));
    expect(deploymentFindFirst).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ where: { serverId: SERVER_ID }, orderBy: { startDate: 'desc' } }),
    );
  });

  it('skips an orphan report whose row was created before the latest wipe job', async () => {
    lifecycleJobFindMany.mockResolvedValue([{ id: 'job-1', createdAt: new Date('2026-10-01T00:00:00Z') }]);
    reportFindMany.mockResolvedValue([
      reportRow('orphan', '2026-09-15T00:00:00Z'),
      reportRow('job-1', '2026-10-01T01:00:00Z'),
    ]);

    const evidence = await repository.getScratchWipeEvidence(DEVICE_ID);

    expect(evidence.latestReport).toEqual({
      actionType: 'deprovision',
      result: 'pass',
      recordedAt: new Date('2026-10-01T00:00:00Z'),
      report: { disks: [WIPED] },
    });
  });

  it('fails closed on an orphan report whose row was created after the latest wipe job', async () => {
    lifecycleJobFindMany.mockResolvedValue([{ id: 'job-1', createdAt: new Date('2026-10-01T00:00:00Z') }]);
    reportFindMany.mockResolvedValue([
      reportRow('orphan', '2026-10-02T00:00:00Z'),
      reportRow('job-1', '2026-10-01T01:00:00Z'),
    ]);

    const evidence = await repository.getScratchWipeEvidence(DEVICE_ID);

    expect(Number.isNaN(evidence.latestReport.recordedAt.getTime())).toBe(true);
  });

  it('dates reports by the jobs of both tables and reports the server state', async () => {
    deploymentFindFirst.mockResolvedValue({ startDate: new Date('2026-08-01T00:00:00Z') });
    lifecycleJobFindMany.mockResolvedValue([{ id: 'lifecycle-job', createdAt: new Date('2026-09-01T00:00:00Z') }]);
    jobFindMany.mockResolvedValue([{ id: 'legacy-job', createdAt: new Date('2026-10-01T00:00:00Z') }]);
    reportFindMany.mockResolvedValue([
      { ...reportRow('lifecycle-job', '2026-10-10T00:00:00Z'), actionType: 'commission' },
      reportRow('legacy-job', '2026-10-11T00:00:00Z'),
    ]);

    await expect(repository.getScratchWipeEvidence(DEVICE_ID)).resolves.toEqual({
      lifecycleStatus: ServerLifecycleStatus.INVENTORY,
      latestReport: {
        actionType: 'deprovision',
        result: 'pass',
        recordedAt: new Date('2026-10-01T00:00:00Z'),
        report: { disks: [WIPED] },
      },
      latestDeploymentStart: new Date('2026-08-01T00:00:00Z'),
    });
  });

  it('looks jobs up for this device only, so a report naming another device job is an orphan', async () => {
    const foreignJob = { id: 'foreign-job', deviceId: 'other-device', createdAt: new Date('2026-10-01T00:00:00Z') };
    const matching = ({ where }: JobLookup) =>
      [foreignJob].filter(
        (job) => where.id.in.includes(job.id) && (where.deviceId === undefined || job.deviceId === where.deviceId),
      );
    lifecycleJobFindMany.mockImplementation(matching);
    jobFindMany.mockImplementation(matching);
    reportFindMany.mockResolvedValue([reportRow('foreign-job', '2026-10-02T00:00:00Z')]);

    const evidence = await repository.getScratchWipeEvidence(DEVICE_ID);

    const scopedLookup = expect.objectContaining({ where: { id: { in: ['foreign-job'] }, deviceId: DEVICE_ID } });
    expect(lifecycleJobFindMany).toHaveBeenCalledWith(scopedLookup);
    expect(jobFindMany).toHaveBeenCalledWith(scopedLookup);
    expect(Number.isNaN(evidence.latestReport.recordedAt.getTime())).toBe(true);
  });
});

describe('BenchmarksRepository device lookups', () => {
  const deviceFindUnique = vi.fn();
  const gpuCount = vi.fn();
  const testRunDelete = vi.fn();
  let repository: BenchmarksRepository;

  beforeEach(async () => {
    deviceFindUnique.mockReset().mockResolvedValue({ role: 'Server', zoneId: 'zone-1' });
    gpuCount.mockReset().mockResolvedValue(8);
    testRunDelete.mockReset().mockResolvedValue({ id: 'run-1' });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BenchmarksRepository,
        {
          provide: PrismaClient,
          useValue: {
            device: { findUnique: deviceFindUnique },
            gpu: { count: gpuCount },
            deviceTestRun: { delete: testRunDelete },
          },
        },
      ],
    }).compile();
    repository = module.get(BenchmarksRepository);
  });

  it('reads only the role and zone of the device', async () => {
    await expect(repository.findDevice(DEVICE_ID)).resolves.toEqual({ role: 'Server', zoneId: 'zone-1' });
    expect(deviceFindUnique).toHaveBeenCalledWith({ where: { id: DEVICE_ID }, select: { role: true, zoneId: true } });
  });

  it('counts the NVIDIA GPUs the inventory lists for the device', async () => {
    await expect(repository.countNvidiaGpus(DEVICE_ID)).resolves.toBe(8);
    expect(gpuCount).toHaveBeenCalledWith({ where: { deviceId: DEVICE_ID, vendor: 'NVIDIA' } });
  });

  it('deletes one test run by id', async () => {
    await repository.deleteDeviceTestRun('run-1');
    expect(testRunDelete).toHaveBeenCalledWith({ where: { id: 'run-1' } });
  });
});
