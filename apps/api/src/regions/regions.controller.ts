import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { AuditAction } from 'src/event-log/audit-action.decorator';
import { RegionsService } from './regions.service';

@Controller()
export class RegionsController {
  constructor(private readonly service: RegionsService) {}

  @TsRestHandler(contract.listRegions)
  list() {
    return tsRestHandler(contract.listRegions, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @TsRestHandler(contract.getRegion)
  getById() {
    return tsRestHandler(contract.getRegion, async ({ params }) => ({
      status: 200,
      body: await this.service.findById(params.id),
    }));
  }

  @AuditAction({ actionKey: 'region.created', resource: 'region', action: 'create' })
  @TsRestHandler(contract.createRegion)
  create() {
    return tsRestHandler(contract.createRegion, async ({ body }) => ({
      status: 201,
      body: await this.service.create(body),
    }));
  }

  @AuditAction({ actionKey: 'region.updated', resource: 'region', action: 'update' })
  @TsRestHandler(contract.updateRegion)
  update() {
    return tsRestHandler(contract.updateRegion, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.id, body),
    }));
  }

  @AuditAction({ actionKey: 'region.deleted', resource: 'region', action: 'delete' })
  @TsRestHandler(contract.deleteRegion)
  delete() {
    return tsRestHandler(contract.deleteRegion, async ({ params }) => {
      await this.service.delete(params.id);
      return { status: 204 as const, body: undefined };
    });
  }
}
