import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { StackService } from './stack.service';

@Controller()
export class StackController {
  constructor(private readonly stackService: StackService) {}

  @TsRestHandler(contract.getStacks)
  getStacks() {
    return tsRestHandler(contract.getStacks, async ({ query }) => {
      const body = await this.stackService.list(query);
      return { status: 200 as const, body };
    });
  }

  @TsRestHandler(contract.getStackById)
  getStackById() {
    return tsRestHandler(contract.getStackById, async ({ params }) => {
      const body = await this.stackService.getGraph(params.id);
      return { status: 200 as const, body };
    });
  }

  @TsRestHandler(contract.getStackGraph)
  getStackGraph() {
    return tsRestHandler(contract.getStackGraph, async ({ params }) => {
      const body = await this.stackService.getGraph(params.id);
      return { status: 200 as const, body };
    });
  }

  @TsRestHandler(contract.createStack)
  createStack() {
    return tsRestHandler(contract.createStack, async ({ body }) => {
      const created = await this.stackService.create(body);
      return { status: 201 as const, body: created };
    });
  }

  @TsRestHandler(contract.validateStack)
  validateStack() {
    return tsRestHandler(contract.validateStack, async ({ body }) => {
      const result = await this.stackService.validate(body);
      return { status: 200 as const, body: result };
    });
  }

  @TsRestHandler(contract.deleteStack)
  deleteStack() {
    return tsRestHandler(contract.deleteStack, async ({ params }) => {
      const body = await this.stackService.remove(params.id);
      return { status: 200 as const, body };
    });
  }

  @TsRestHandler(contract.pauseStack)
  pauseStack() {
    return tsRestHandler(contract.pauseStack, async ({ params }) => {
      const body = await this.stackService.pause(params.id);
      return { status: 200 as const, body };
    });
  }

  @TsRestHandler(contract.resumeStack)
  resumeStack() {
    return tsRestHandler(contract.resumeStack, async ({ params }) => {
      const body = await this.stackService.resume(params.id);
      return { status: 200 as const, body };
    });
  }

  @TsRestHandler(contract.getStackProvisioning)
  getStackProvisioning() {
    return tsRestHandler(contract.getStackProvisioning, async ({ params }) => {
      const body = await this.stackService.provisioning(params.id);
      return { status: 200 as const, body };
    });
  }
}
