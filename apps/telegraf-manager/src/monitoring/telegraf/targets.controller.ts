import { networkInterfaces } from 'node:os';

import { Body, Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import {
  targetUpsertBodySchema,
  targetsSnapshotSchema,
  validateTelegrafAddendum,
  zoneTelegrafConfigSchema,
} from '@repo/monitoring-common';

import { logInfo, logWarning } from '../../logger';

import { TargetRegistry } from './target-registry';
import { TelegrafConfigCheck } from './telegraf-config-check';

const APP_CLASS_NAME = 'targets-controller';

@Controller()
export class TargetsController {
  constructor(
    private readonly registry: TargetRegistry,
    private readonly configCheck: TelegrafConfigCheck,
  ) {}

  @Put('api/targets')
  @HttpCode(204)
  async snapshot(@Body() body: unknown): Promise<void> {
    const { devices, zone_config } = targetsSnapshotSchema.parse(body);
    if (zone_config !== undefined) await this.applyZoneConfig(zone_config);
    this.registry.replaceAll(devices);
    logInfo(`targets snapshot: ${devices.length} devices`, { appClassName: APP_CLASS_NAME });
  }

  @Put('api/targets/:deviceId')
  @HttpCode(204)
  upsert(@Param('deviceId') deviceId: string, @Body() body: unknown): void {
    this.registry.upsert({ device_id: deviceId, ...targetUpsertBodySchema.parse(body) });
  }

  @Delete('api/targets/:deviceId')
  @HttpCode(204)
  remove(@Param('deviceId') deviceId: string): void {
    this.registry.remove(deviceId);
  }

  // re-validated here, with this host's addresses the hub can't know, then loaded by telegraf itself; a
  // rejected addendum is dropped and the generated config keeps rendering.
  private async applyZoneConfig(raw: unknown): Promise<void> {
    const parsed = zoneTelegrafConfigSchema.safeParse(raw);
    if (!parsed.success) {
      logWarning(`ignoring malformed zone config: ${parsed.error.message}`, { appClassName: APP_CLASS_NAME });
      return;
    }
    const config = parsed.data;
    const result =
      config.addendum === null ? null : validateTelegrafAddendum(config.addendum, { localAddresses: localAddresses() });
    const validated = result !== null && 'toml' in result ? result.toml : null;
    // the validator checks structure and safety; only telegraf knows its plugins' option names and types
    const refusal = validated === null ? null : await this.configCheck.check(validated);
    const addendum = refusal === null ? validated : null;
    if (!this.registry.setZoneConfig({ config, addendum })) return;

    if (refusal !== null) {
      logWarning(`zone addendum refused by telegraf, rendering without it: ${refusal}`, {
        appClassName: APP_CLASS_NAME,
      });
    }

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
