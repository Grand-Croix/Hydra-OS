import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { AuditAction } from 'src/event-log/audit-action.decorator';
import { ManufacturersService } from './manufacturers.service';

@Controller()
export class ManufacturersController {
  constructor(private readonly service: ManufacturersService) {}

  @TsRestHandler(contract.listManufacturers)
  async list() {
    return tsRestHandler(contract.listManufacturers, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @TsRestHandler(contract.getManufacturer)
  async getById() {
    return tsRestHandler(contract.getManufacturer, async ({ params }) => ({
      status: 200,
      body: await this.service.findById(params.id),
    }));
  }

  @AuditAction({ actionKey: 'manufacturer.created', resource: 'manufacturer', action: 'create' })
  @TsRestHandler(contract.createManufacturer)
  async create() {
    return tsRestHandler(contract.createManufacturer, async ({ body }) => ({
      status: 201,
      body: await this.service.create(body),
    }));
  }

  @AuditAction({ actionKey: 'manufacturer.updated', resource: 'manufacturer', action: 'update' })
  @TsRestHandler(contract.updateManufacturer)
  async update() {
    return tsRestHandler(contract.updateManufacturer, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.id, body),
    }));
  }

  @AuditAction({ actionKey: 'manufacturer.deleted', resource: 'manufacturer', action: 'delete' })
  @TsRestHandler(contract.deleteManufacturer)
  async delete() {
    return tsRestHandler(contract.deleteManufacturer, async ({ params }) => {
      await this.service.delete(params.id);
      return { status: 204 as const, body: undefined };
    });
  }
}
