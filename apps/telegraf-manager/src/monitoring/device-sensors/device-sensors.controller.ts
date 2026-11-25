import { Controller, Get, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  KIND_CDU,
  KIND_PDU,
  KIND_SERVER,
  KIND_SWITCH,
  type ManagerDeviceStatesResponse,
  type MonitoringTier,
} from '@repo/monitoring-common';
import { isRecord } from '@repo/utils';

import { deviceSensorsRequestSchema } from '../monitoring.schema';
import { TargetRegistry } from '../telegraf/target-registry';

import { DeviceSensorsService } from './device-sensors.service';

// pdus and switches are tracked by the zone controller's snmp probe and arrive as its floor in tierOf
const TRACKED_KINDS: ReadonlySet<string> = new Set([KIND_SERVER, KIND_CDU, KIND_PDU, KIND_SWITCH]);

@Controller()
export class DeviceSensorsController {
  constructor(
    private readonly deviceSensors: DeviceSensorsService,
    private readonly registry: TargetRegistry,
  ) {}

  @Post('api/monitoring/device/sensors')
  async collect(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const parsed = deviceSensorsRequestSchema.safeParse(isRecord(req.body) ? req.body : {});
    if (!parsed.success) {
      await reply.status(400).send({ error: parsed.error.message });
      return;
    }

    const { device_id, kind, group } = parsed.data;
    const { points, authRejected } = await this.deviceSensors.collect(device_id, kind, group);
    // Always-present credential health so a rotation failure is a visible 0, not just missing series.
    await reply.status(200).send({ ...points, status: { bmc_auth_ok: authRejected ? 0 : 1 } });
  }

  // the collect-time tier (zone controller floor plus direct-redfish outcomes), which the zone controller
  // relays to the hub
  @Get('api/monitoring/device/states')
  states(): ManagerDeviceStatesResponse {
    const devices: Record<string, MonitoringTier> = {};
    for (const device of this.registry.listMonitored()) {
      const tier = TRACKED_KINDS.has(device.kind) ? this.deviceSensors.tierOf(device.device_id) : null;
      if (tier !== null) devices[device.device_id] = tier;
    }
    return { devices };
  }
}
