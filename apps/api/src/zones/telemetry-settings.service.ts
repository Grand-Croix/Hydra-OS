import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  listZoneTelemetryDevices,
  setZoneTelemetryDevicePaused,
  writeZoneMonitoringRows,
  type ZoneTelemetryDevicesResult,
} from '@repo/lifecycle';
import {
  checkZoneMonitoringSettings,
  settingsFromRows,
  settingsToRowChanges,
  zoneMonitoringResponse,
} from '@repo/monitoring-common';

import {
  ZoneTelemetryDevicesQuerySchema,
  type ZoneTelemetryDevice,
  type ZoneTelemetrySettings,
  type ZoneTelemetrySettingsResponse,
} from '@repo/api-client';
import type Redis from 'ioredis';
import { TelegrafConfigPublisherService } from 'src/brokkr-bridge/telegraf/telegraf-config-publisher.service';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { REDIS_CLIENT } from 'src/common/redis';
import { requireZoneOwnership } from 'src/common/zone-ownership';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { z } from 'zod';
import { ZONE_TELEMETRY_POLICY, type ZoneTelemetryPolicy } from './zone-telemetry-policy';

@Injectable()
export class TelemetrySettingsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly contextService: ContextService,
    private readonly publisher: TelegrafConfigPublisherService,
    @Inject(REDIS_CLIENT) private readonly redis: Pick<Redis, 'mget'>,
    @Inject(ZONE_TELEMETRY_POLICY) private readonly policy: ZoneTelemetryPolicy,
    @Logger(TelemetrySettingsService.name) private readonly logger: LoggerService,
  ) {}

  async getZoneTelemetrySettings(zoneId: string): Promise<ZoneTelemetrySettingsResponse> {
    this.assertHubTab();
    this.contextService.requirePermission('zone', 'read');
    await this.assertZone(zoneId);

    const rows = await this.prisma.zoneMonitoring.findMany({ where: { zoneId }, select: { key: true, value: true } });
    return toResponse(settingsFromRows(rows));
  }

  async updateZoneTelemetrySettings(
    zoneId: string,
    body: ZoneTelemetrySettings,
  ): Promise<ZoneTelemetrySettingsResponse> {
    this.assertHubTab();
    this.contextService.requirePermission('zone', 'update');

    const { settings, problems } = checkZoneMonitoringSettings(body);
    if (problems.length > 0) {
      throw new BadRequestException(problems.join('; '));
    }
    await this.assertZone(zoneId);

    await writeZoneMonitoringRows(this.prisma, zoneId, settingsToRowChanges(settings));

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `Telemetry settings updated for zone ${zoneId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    await this.publisher.publishZone(zoneId);

    return toResponse(settings);
  }

  async listZoneTelemetryDevices(
    zoneId: string,
    query: z.infer<typeof ZoneTelemetryDevicesQuerySchema>,
  ): Promise<ZoneTelemetryDevicesResult> {
    this.assertHubTab();
    this.contextService.requirePermission('zone', 'read');
    await this.assertZone(zoneId);
    return listZoneTelemetryDevices(this.prisma, this.redis, zoneId, query);
  }

  async updateZoneTelemetryDevice(
    zoneId: string,
    deviceId: string,
    body: { monitoringPaused: boolean },
  ): Promise<ZoneTelemetryDevice> {
    this.assertHubTab();
    this.contextService.requirePermission('zone', 'update');
    await this.assertZone(zoneId);

    const device = await setZoneTelemetryDevicePaused(this.prisma, this.redis, zoneId, deviceId, body.monitoringPaused);
    if (!device) throw new NotFoundException('Device not found in this zone');

    const audit = this.contextService.buildAuditPayload();
    this.logger.log(
      `Monitoring ${body.monitoringPaused ? 'paused' : 'resumed'} for device ${deviceId} in zone ${zoneId} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    await this.publisher.publishZone(zoneId);
    return device;
  }

  private assertHubTab(): void {
    if (!this.policy.hubTabEnabled()) throw new NotFoundException();
  }

  private async assertZone(zoneId: string): Promise<void> {
    await requireZoneOwnership(this.prisma, zoneId, this.contextService.organizationId);
  }
}

function toResponse(settings: ZoneTelemetrySettings): ZoneTelemetrySettingsResponse {
  return zoneMonitoringResponse(settings);
}
