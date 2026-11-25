import { Injectable } from '@nestjs/common';
import { humanUserWhere, JobType } from '@repo/database';
import { DeviceSpecHelper } from '@repo/device-domain';
import { PrismaClient } from 'src/prisma/prisma.client';

export type FailureJob = {
  // True when the id resolved to a LifecycleJob (vs. a legacy Job); drives the event's lifecycleJobId.
  isLifecycle: boolean;
  jobType: JobType;
  error: string | null;
};

@Injectable()
export class DeviceNotificationsRepository {
  constructor(private readonly prismaService: PrismaClient) {}

  async getFailureJob(jobId: string): Promise<FailureJob | null> {
    const lifecycleJob = await this.prismaService.lifecycleJob.findUnique({
      where: { id: jobId },
      select: { jobType: true, error: true },
    });
    if (lifecycleJob) {
      return { isLifecycle: true, jobType: lifecycleJob.jobType, error: lifecycleJob.error };
    }

    const legacyJob = await this.prismaService.job.findUnique({
      where: { id: jobId },
      select: { jobType: true, error: true },
    });
    if (legacyJob) {
      return { isLifecycle: false, jobType: legacyJob.jobType, error: legacyJob.error };
    }

    return null;
  }

  async getDeviceWithSupplierAndDeployment(deviceId: string) {
    // No `select`: all Device scalars come back, including nullable `role`
    // (commissioning hosts stay role=null until Acknowledge).
    const row = await this.prismaService.device.findUnique({
      where: { id: deviceId },
      include: {
        zone: { include: { region: true } },
        supplier: {
          include: {
            members: {
              where: {
                deletedAt: null,
                user: humanUserWhere,
                assignedRole: {
                  rolePermissions: { some: { permission: { resource: 'device', action: 'update' } } },
                },
              },
              include: {
                user: true,
              },
            },
          },
        },
        server: {
          include: {
            deployments: {
              where: {
                endDate: null,
              },
              include: {
                deployer: true,
                customer: true,
                baseLayer: true,
                lifecycleActions: {
                  orderBy: {
                    performedAt: 'desc',
                  },
                },
              },
            },
          },
        },
        interfaces: {
          where: { deletedAt: null },
          include: {
            ipAddresses: {
              where: { deletedAt: null },
              include: { natOutside: { where: { deletedAt: null }, select: { address: true } } },
            },
          },
        },
      },
    });

    if (!row) {
      return null;
    }

    const { server, ...deviceWithoutServer } = row;
    const device = { ...deviceWithoutServer, deployments: server?.deployments ?? [] };

    return {
      deviceId: device.id,
      primaryIp4: DeviceSpecHelper.ipv4(device) || null,
      primaryIp6: DeviceSpecHelper.ipv6(device) || null,
      device,
    };
  }
}
