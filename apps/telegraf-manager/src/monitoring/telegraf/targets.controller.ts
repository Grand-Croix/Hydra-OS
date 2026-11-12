import { networkInterfaces } from 'node:os';

import { Body, Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import { validateTelegrafAddendum, zoneTelegrafConfigSchema } from '@repo/monitoring-common';

import { logInfo, logWarning } from '../../logger';

import { TargetRegistry } from './target-registry';
import { targetUpsertBodySchema, targetsSnapshotSchema } from './targets.schema';

const APP_CLASS_NAME = 'targets-controller';

@Controller()
export class TargetsController {
  constructor(private readonly registry: TargetRegistry) {}

  @Put('api/targets')
  @HttpCode(204)
  snapshot(@Body() body: unknown): void {
    const { devices, zone_config } = targetsSnapshotSchema.parse(body);
    if (zone_config !== undefined) this.applyZoneConfig(zone_config);
    this.registry.replaceAll(
      devices.map((d) => ({
        device_id: d.device_id,
        kind: d.kind,
        pdu_profile: d.pdu_profile,
        bmc_ip: d.bmc_ip,
        address_families: d.address_families,
        icmp_addresses: d.icmp_addresses,
        monitoring_tier: d.monitoring_tier,
        snmp_v3: d.snmp_v3,
        snmp_community: d.snmp_community,
        switch_nos: d.switch_nos,
        internal_name: d.internal_name,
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
      snmp_v3: d.snmp_v3,
      snmp_community: d.snmp_community,
      switch_nos: d.switch_nos,
      internal_name: d.internal_name,
    });
  }

  @Delete('api/targets/:deviceId')
  @HttpCode(204)
  remove(@Param('deviceId') deviceId: string): void {
    this.registry.remove(deviceId);
  }

  // re-validated here, with this host's addresses the hub can't know; a rejected addendum is dropped
  // and the generated config keeps rendering.
  private applyZoneConfig(raw: unknown): void {
    const parsed = zoneTelegrafConfigSchema.safeParse(raw);
    if (!parsed.success) {
      logWarning(`ignoring malformed zone config: ${parsed.error.message}`, { appClassName: APP_CLASS_NAME });
      return;
    }
    const config = parsed.data;
    const result =
      config.addendum === null ? null : validateTelegrafAddendum(config.addendum, { localAddresses: localAddresses() });
    const addendum = result !== null && 'toml' in result ? result.toml : null;
    if (!this.registry.setZoneConfig({ config, addendum })) return;

    if (result !== null && 'errors' in result) {
      logWarning(`zone addendum rejected, rendering without it: ${result.errors.join('; ')}`, {
        appClassName: APP_CLASS_NAME,
      });
    }
    logInfo(
      `zone config applied: intervals=${JSON.stringify(config.intervalsSeconds)} paused=${config.pausedDeviceIds.length} addendum=${addendum !== null}`,
      { appClassName: APP_CLASS_NAME },
    );
  }
}

function localAddresses(): Set<string> {
  const out = new Set<string>();
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) out.add(entry.address.split('%')[0]?.toLowerCase() ?? entry.address);
  }
  return out;
}
