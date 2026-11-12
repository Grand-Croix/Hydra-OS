import { Injectable } from '@nestjs/common';
import { DeviceTestType, GpuVendor } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';
import { latestWipeReport, type ScratchWipeEvidence } from './scratch-allowlist';

@Injectable()
export class BenchmarksRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createRunningDeviceTestRun(deviceId: string, type: DeviceTestType) {
    return this.prisma.deviceTestRun.create({
      data: {
        device: { connect: { id: deviceId } },
        type,
        status: 'Running',
      },
    });
  }

  async deleteDeviceTestRun(id: string) {
    return this.prisma.deviceTestRun.delete({ where: { id } });
  }

  async findDevice(deviceId: string) {
    return this.prisma.device.findUnique({ where: { id: deviceId }, select: { role: true, zoneId: true } });
  }

  async countNvidiaGpus(deviceId: string): Promise<number> {
    return this.prisma.gpu.count({ where: { deviceId, vendor: GpuVendor.NVIDIA } });
  }

  async getScratchWipeEvidence(deviceId: string): Promise<ScratchWipeEvidence | null> {
    const server = await this.prisma.server.findUnique({
      where: { deviceId },
      select: { id: true, lifecycleStatus: true },
    });
    if (!server) {
      return null;
    }
    const [reports, latestDeployment] = await Promise.all([
      this.prisma.sanitizationReport.findMany({
        where: { serverId: server.id },
        select: { jobId: true, actionType: true, result: true, report: true, createdAt: true },
      }),
      this.prisma.deployment.findFirst({
        where: { serverId: server.id },
        orderBy: { startDate: 'desc' },
        select: { startDate: true },
      }),
    ]);
    // job_id is echoed by the agent, so only this device's own jobs may date its reports
    const jobScope = { id: { in: reports.map((report) => report.jobId) }, deviceId };
    const [lifecycleJobs, jobs] = await Promise.all([
      this.prisma.lifecycleJob.findMany({ where: jobScope, select: { id: true, createdAt: true } }),
      this.prisma.job.findMany({ where: jobScope, select: { id: true, createdAt: true } }),
    ]);
    const stored = reports.map((report) => ({
      jobId: report.jobId,
      actionType: report.actionType,
      result: report.result,
      report: report.report,
      receivedAt: report.createdAt,
    }));
    return {
      lifecycleStatus: server.lifecycleStatus,
      latestReport: latestWipeReport(stored, [...lifecycleJobs, ...jobs]),
      latestDeploymentStart: latestDeployment?.startDate ?? null,
    };
  }
}
