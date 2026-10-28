import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { TagService } from './tag.service';

@Controller()
export class TagController {
  constructor(private readonly service: TagService) {}

  @TsRestHandler(contract.listTags)
  async list() {
    return tsRestHandler(contract.listTags, async ({ query }) => ({
      status: 200,
      body: await this.service.list(query),
    }));
  }

  @TsRestHandler(contract.listTagFilterOptions)
  async listFilterOptions() {
    return tsRestHandler(contract.listTagFilterOptions, async ({ query }) => ({
      status: 200,
      body: await this.service.filterOptions(query.objectType),
    }));
  }

  @TsRestHandler(contract.getTag)
  async getById() {
    return tsRestHandler(contract.getTag, async ({ params }) => ({
      status: 200,
      body: await this.service.findById(params.id),
    }));
  }

  @TsRestHandler(contract.createTag)
  async create() {
    return tsRestHandler(contract.createTag, async ({ body }) => ({
      status: 201,
      body: await this.service.create(body),
    }));
  }

  @TsRestHandler(contract.updateTag)
  async update() {
    return tsRestHandler(contract.updateTag, async ({ params, body }) => ({
      status: 200,
      body: await this.service.update(params.id, body),
    }));
  }

  @TsRestHandler(contract.deleteTag)
  async delete() {
    return tsRestHandler(contract.deleteTag, async ({ params }) => {
      await this.service.delete(params.id);
      return { status: 204 as const, body: undefined };
    });
  }

  @TsRestHandler(contract.listTagAssignments)
  async listAssignments() {
    return tsRestHandler(contract.listTagAssignments, async ({ params, query }) => ({
      status: 200,
      body: await this.service.listAssignments(params.id, query),
    }));
  }

  @TsRestHandler(contract.assignTag)
  async assign() {
    return tsRestHandler(contract.assignTag, async ({ params, body }) => ({
      status: 201,
      body: await this.service.assign(params.id, body),
    }));
  }

  @TsRestHandler(contract.getObjectTags)
  async getObjectTags() {
    return tsRestHandler(contract.getObjectTags, async ({ params }) => ({
      status: 200,
      body: await this.service.getObjectTags(params),
    }));
  }

  @TsRestHandler(contract.replaceObjectTags)
  async replaceObjectTags() {
    return tsRestHandler(contract.replaceObjectTags, async ({ params, body }) => ({
      status: 200,
      body: await this.service.replaceObjectTags(params, body),
    }));
  }

  @TsRestHandler(contract.unassignTag)
  async unassign() {
    return tsRestHandler(contract.unassignTag, async ({ params: { id, ...input } }) => {
      await this.service.unassign(id, input);
      return { status: 204 as const, body: undefined };
    });
  }
}
