import { Body, Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';

import { logInfo } from '../../logger';

import { TargetRegistry } from './target-registry';
import { targetUpsertBodySchema, targetsSnapshotSchema } from './targets.schema';

const APP_CLASS_NAME = 'targets-controller';

@Controller()
export class TargetsController {
  constructor(private readonly registry: TargetRegistry) {}

  @Put('api/targets')
  @HttpCode(204)
  snapshot(@Body() body: unknown): void {
    const { devices } = targetsSnapshotSchema.parse(body);
    this.registry.replaceAll(
      devices.map((d) => ({
        device_id: d.device_id,
        kind: d.kind,
        pdu_profile: d.pdu_profile,
        bmc_ip: d.bmc_ip,
        address_families: d.address_families,
        icmp_addresses: d.icmp_addresses,
        monitoring_tier: d.monitoring_tier,
      })),
    );
    logInfo(`targets snapshot: ${devices.length} devices`, { appClassName: APP_CLASS_NAME });
  }

  @Put('api/targets/:deviceId')
  @HttpCode(204)
  upsert(@Param('deviceId') deviceId: string, @Body() body: unknown): void {
    const d = targetUpsertBodySchema.parse(body);
    this.registry.upsert({
      device_id: deviceId,
      kind: d.kind,
      pdu_profile: d.pdu_profile,
      bmc_ip: d.bmc_ip,
      address_families: d.address_families,
      icmp_addresses: d.icmp_addresses,
      monitoring_tier: d.monitoring_tier,
    });
  }

  @Delete('api/targets/:deviceId')
  @HttpCode(204)
  remove(@Param('deviceId') deviceId: string): void {
    this.registry.remove(deviceId);
  }
}
