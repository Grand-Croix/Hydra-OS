import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { AuditAction } from 'src/event-log/audit-action.decorator';
import { ColocationsService } from './colocations.service';

@Controller()
export class ColocationsController {
  constructor(private readonly service: ColocationsService) {}

  @TsRestHandler(contract.listColocations)
  list() {
    return tsRestHandler(contract.listColocations, async ({ params, query }) => ({
      status: 200,
      body: await this.service.list(params.facilityId, query),
    }));
  }

  @TsRestHandler(contract.getColocation)
  getById() {
    return tsRestHandler(contract.getColocation, async ({ params }) => ({
      status: 200,
      body: await this.service.findById(params.facilityId, params.colocationId),
    }));
  }

  @AuditAction({ actionKey: 'colocation.created', resource: 'colocation', action: 'create' })
  @TsRestHandler(contract.createColocation)
  create() {
    return tsRestHandler(contract.createColocation, async ({ params, body }) => ({
      status: 201,
      body: await this.service.create(params.facilityId, body),
    }));
  }

  @AuditAction({ actionKey: 'colocation.updated', resource: 'colocation', action: 'update' })
  @TsRestHandler(contract.updateColocation)
  update() {
    return tsRestHandler(contract.updateColocation, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.facilityId, params.colocationId, body),
    }));
  }

  @AuditAction({ actionKey: 'colocation.deleted', resource: 'colocation', action: 'delete' })
  @TsRestHandler(contract.deleteColocation)
  delete() {
    return tsRestHandler(contract.deleteColocation, async ({ params }) => {
      await this.service.delete(params.facilityId, params.colocationId);
      return { status: 204 as const, body: undefined };
    });
  }

  @TsRestHandler(contract.listColocationZones)
  listZones() {
    return tsRestHandler(contract.listColocationZones, async ({ params, query }) => ({
      status: 200,
      body: await this.service.listZones(params.facilityId, params.colocationId, query),
    }));
  }

  @AuditAction({ actionKey: 'colocation.zone-attached', resource: 'colocation', action: 'update' })
  @TsRestHandler(contract.attachColocationZone)
  attachZone() {
    return tsRestHandler(contract.attachColocationZone, async ({ params, body }) => {
      await this.service.attachZone(params.facilityId, params.colocationId, body);
      return { status: 204 as const, body: undefined };
    });
  }

  @AuditAction({ actionKey: 'colocation.zone-detached', resource: 'colocation', action: 'update' })
  @TsRestHandler(contract.detachColocationZone)
  detachZone() {
    return tsRestHandler(contract.detachColocationZone, async ({ params }) => {
      await this.service.detachZone(params.facilityId, params.colocationId, params.zoneId);
      return { status: 204 as const, body: undefined };
    });
  }
}
