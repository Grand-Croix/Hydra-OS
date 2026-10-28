import { Controller, UseGuards } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SupplyOrganizationGuard } from 'src/auth/guards/supply-organization.guard';
import { DevicePrimaryIpService } from './device-primary-ip.service';

@UseGuards(SupplyOrganizationGuard)
@Controller()
export class DevicePrimaryIpController {
  constructor(private readonly service: DevicePrimaryIpService) {}

  @TsRestHandler(contract.getDevicePrimaryIps)
  async get() {
    return tsRestHandler(contract.getDevicePrimaryIps, async ({ params }) => ({
      status: 200,
      body: await this.service.get(params.deviceId),
    }));
  }

  @TsRestHandler(contract.setDevicePrimaryIps)
  async set() {
    return tsRestHandler(contract.setDevicePrimaryIps, async ({ params, body }) => ({
      status: 200,
      body: await this.service.set(params.deviceId, body),
    }));
  }
}
