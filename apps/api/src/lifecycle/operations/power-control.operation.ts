import { Injectable } from '@nestjs/common';
import { ServerPowerStatus } from '@repo/database';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { withPowerChangeSource } from 'src/devices/device-status-effects/power-change-source';
import { PrismaClient } from 'src/prisma/prisma.client';
import { ZctrlPowerControlService } from 'src/zctrl/lifecycle/power-control.service';

@Injectable()
export class PowerControlOperation {
  constructor(
    private readonly zctrlPowerControl: ZctrlPowerControlService,
    private readonly prisma: PrismaClient,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
  ) {}

  async dispatch(deviceId: string, jobId: string, operation: 'on' | 'off'): Promise<void> {
    const powerStatus = operation === 'on' ? ServerPowerStatus.PoweringOn : ServerPowerStatus.PoweringOff;
    await withPowerChangeSource('power_command', () =>
      this.prisma.device.update({
        where: { id: deviceId },
        data: { lastJobId: jobId, server: { upsert: { create: { powerStatus }, update: { powerStatus } } } },
      }),
    );
    this.deviceTelemetrySync.markDirty([deviceId]);

    if (operation === 'on') {
      await this.zctrlPowerControl.powerOnDevice(deviceId, jobId);
    } else {
      await this.zctrlPowerControl.powerOffDevice(deviceId, jobId);
    }
  }
}
