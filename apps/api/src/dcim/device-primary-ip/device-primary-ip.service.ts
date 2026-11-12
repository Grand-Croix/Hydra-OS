import { Injectable } from '@nestjs/common';
import type { DevicePrimaryIps, SetDevicePrimaryIpsRequest } from '@repo/api-client';
import { describePrimaryIps } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { DevicePrimaryIpRecord } from './device-primary-ip.record';

@Injectable()
export class DevicePrimaryIpService {
  constructor(
    private readonly contextService: ContextService,
    @Logger(DevicePrimaryIpService.name) private readonly logger: LoggerService,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
  ) {}

  async get(deviceId: string): Promise<DevicePrimaryIps> {
    return (await DevicePrimaryIpRecord.findByDeviceIdOrThrow(deviceId)).primaryIps;
  }

  async set(deviceId: string, input: SetDevicePrimaryIpsRequest): Promise<DevicePrimaryIps> {
    const { primaryIps } = await DevicePrimaryIpRecord.setForDevice(deviceId, input);
    this.deviceTelemetrySync.markDirty([deviceId]);
    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `Device ${deviceId} primary IPs set | ${describePrimaryIps(primaryIps)} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    return primaryIps;
  }
}
