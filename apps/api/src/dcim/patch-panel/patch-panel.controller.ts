import { Controller, UseGuards } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SupplyOrganizationGuard } from 'src/auth/guards/supply-organization.guard';
import { PatchPanelService } from './patch-panel.service';

@UseGuards(SupplyOrganizationGuard)
@Controller()
export class PatchPanelController {
  constructor(private readonly service: PatchPanelService) {}

  @TsRestHandler(contract.listPatchPanels)
  async list() {
    return tsRestHandler(contract.listPatchPanels, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @TsRestHandler(contract.getPatchPanelById)
  async getById() {
    return tsRestHandler(contract.getPatchPanelById, async ({ params }) => ({
      status: 200,
      body: await this.service.findByDeviceId(params.deviceId),
    }));
  }

  @TsRestHandler(contract.updatePatchPanel)
  async update() {
    return tsRestHandler(contract.updatePatchPanel, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.deviceId, body),
    }));
  }

  @TsRestHandler(contract.decommissionPatchPanel)
  async decommission() {
    return tsRestHandler(contract.decommissionPatchPanel, async ({ params }) => {
      await this.service.decommission(params.deviceId);
      return { status: 204 as const, body: undefined };
    });
  }
}
