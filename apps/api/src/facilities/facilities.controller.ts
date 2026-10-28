import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { AuditAction } from 'src/event-log/audit-action.decorator';
import { FacilitiesService } from './facilities.service';

@Controller()
export class FacilitiesController {
  constructor(private readonly service: FacilitiesService) {}

  @TsRestHandler(contract.listFacilities)
  list() {
    return tsRestHandler(contract.listFacilities, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @TsRestHandler(contract.getFacility)
  getById() {
    return tsRestHandler(contract.getFacility, async ({ params }) => ({
      status: 200,
      body: await this.service.findById(params.facilityId),
    }));
  }

  @AuditAction({ actionKey: 'facility.created', resource: 'facility', action: 'create' })
  @TsRestHandler(contract.createFacility)
  create() {
    return tsRestHandler(contract.createFacility, async ({ body }) => ({
      status: 201,
      body: await this.service.create(body),
    }));
  }

  @AuditAction({ actionKey: 'facility.updated', resource: 'facility', action: 'update' })
  @TsRestHandler(contract.updateFacility)
  update() {
    return tsRestHandler(contract.updateFacility, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.facilityId, body),
    }));
  }

  @AuditAction({ actionKey: 'facility.deleted', resource: 'facility', action: 'delete' })
  @TsRestHandler(contract.deleteFacility)
  delete() {
    return tsRestHandler(contract.deleteFacility, async ({ params }) => {
      await this.service.delete(params.facilityId);
      return { status: 204 as const, body: undefined };
    });
  }
}
