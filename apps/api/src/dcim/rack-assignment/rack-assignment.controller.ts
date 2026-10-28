import { Controller, UseGuards } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SupplyOrganizationGuard } from 'src/auth/guards/supply-organization.guard';
import { AuditAction } from 'src/event-log/audit-action.decorator';
import { RackAssignmentService } from './rack-assignment.service';

@UseGuards(SupplyOrganizationGuard)
@Controller()
export class RackAssignmentController {
  constructor(private readonly service: RackAssignmentService) {}

  @TsRestHandler(contract.listDcimRackAssignments)
  async list() {
    return tsRestHandler(contract.listDcimRackAssignments, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @AuditAction({ actionKey: 'rack.device-assigned', resource: 'rack-assignment', action: 'create' })
  @TsRestHandler(contract.assignDeviceToRack)
  async assign() {
    return tsRestHandler(contract.assignDeviceToRack, async ({ body }) => ({
      status: 201,
      body: await this.service.assign(body),
    }));
  }

  @AuditAction({ actionKey: 'rack.device-moved', resource: 'rack-assignment', action: 'update' })
  @TsRestHandler(contract.updateRackAssignment)
  async update() {
    return tsRestHandler(contract.updateRackAssignment, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.id, body),
    }));
  }

  @AuditAction({ actionKey: 'rack.device-unassigned', resource: 'rack-assignment', action: 'delete' })
  @TsRestHandler(contract.unassignDeviceFromRack)
  async unassign() {
    return tsRestHandler(contract.unassignDeviceFromRack, async ({ params }) => {
      await this.service.unassign(params.id);
      return { status: 204 as const, body: undefined };
    });
  }
}
