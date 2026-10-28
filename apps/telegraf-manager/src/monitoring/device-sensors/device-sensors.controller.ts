import { Controller, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { isRecord } from '@repo/utils';

import { deviceSensorsRequestSchema } from '../monitoring.schema';

import { DeviceSensorsService } from './device-sensors.service';

@Controller()
export class DeviceSensorsController {
  constructor(private readonly deviceSensors: DeviceSensorsService) {}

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
}
