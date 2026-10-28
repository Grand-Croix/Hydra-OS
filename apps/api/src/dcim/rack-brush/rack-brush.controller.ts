import { Controller, UseGuards } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SupplyOrganizationGuard } from 'src/auth/guards/supply-organization.guard';
import { RackBrushService } from './rack-brush.service';

@UseGuards(SupplyOrganizationGuard)
@Controller()
export class RackBrushController {
  constructor(private readonly service: RackBrushService) {}

  @TsRestHandler(contract.listRackBrushes)
  async list() {
    return tsRestHandler(contract.listRackBrushes, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @TsRestHandler(contract.getRackBrushById)
  async getById() {
    return tsRestHandler(contract.getRackBrushById, async ({ params }) => ({
      status: 200,
      body: await this.service.findByDeviceId(params.deviceId),
    }));
  }

  @TsRestHandler(contract.updateRackBrush)
  async update() {
    return tsRestHandler(contract.updateRackBrush, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.deviceId, body),
    }));
  }

  @TsRestHandler(contract.decommissionRackBrush)
  async decommission() {
    return tsRestHandler(contract.decommissionRackBrush, async ({ params }) => {
      await this.service.decommission(params.deviceId);
      return { status: 204 as const, body: undefined };
    });
  }
}
