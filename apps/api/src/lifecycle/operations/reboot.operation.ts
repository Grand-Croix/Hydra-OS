import { Injectable } from '@nestjs/common';
import { ServerPowerStatus } from '@repo/database';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { withPowerChangeSource } from 'src/devices/device-status-effects/power-change-source';
import { PrismaClient } from 'src/prisma/prisma.client';
import { ZctrlPowerControlService } from 'src/zctrl/lifecycle/power-control.service';

@Injectable()
export class RebootOperation {
  constructor(
    private readonly zctrlPowerControl: ZctrlPowerControlService,
    private readonly prisma: PrismaClient,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
  ) {}

  async dispatch(deviceId: string, jobId: string): Promise<void> {
    await withPowerChangeSource('power_command', () =>
      this.prisma.device.update({
        where: { id: deviceId },
        data: {
          lastJobId: jobId,
          server: {
            upsert: {
              create: { powerStatus: ServerPowerStatus.Rebooting },
              update: { powerStatus: ServerPowerStatus.Rebooting },
            },
          },
        },
      }),
    );
    this.deviceTelemetrySync.markDirty([deviceId]);
    await this.zctrlPowerControl.rebootDevice(deviceId, jobId);
  }
}
