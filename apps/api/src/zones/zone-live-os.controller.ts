import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { ZoneLiveOsService } from './zone-live-os.service';

@Controller()
export class ZoneLiveOsController {
  constructor(private readonly zoneLiveOsService: ZoneLiveOsService) {}

  @TsRestHandler(contract.getZoneLiveOs)
  async getZoneLiveOs() {
    return tsRestHandler(contract.getZoneLiveOs, async ({ params }) => ({
      status: 200 as const,
      body: await this.zoneLiveOsService.getZoneLiveOs(params.zoneId),
    }));
  }

  @TsRestHandler(contract.updateZoneLiveOs)
  async updateZoneLiveOs() {
    return tsRestHandler(contract.updateZoneLiveOs, async ({ params, body }) => ({
      status: 200 as const,
      body: await this.zoneLiveOsService.updateZoneLiveOs(params.zoneId, body),
    }));
  }
}
