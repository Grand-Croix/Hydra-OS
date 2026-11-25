import { SecretResponse } from '@hydrahost/plugin-sdk/nest';
import { Controller } from '@nestjs/common';
import { contract } from '@repo/api-client';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { AuditAction } from 'src/event-log/audit-action.decorator';
import { SERVICE_USER_EVENTS, SERVICE_USER_MANAGE_INTENT } from './organization-service-users.events';
import { OrganizationServiceUsersService } from './organization-service-users.service';

@Controller()
export class OrganizationServiceUsersController {
  constructor(private readonly serviceUsersService: OrganizationServiceUsersService) {}

  @TsRestHandler(contract.listServiceUsers)
  async listServiceUsers() {
    return tsRestHandler(contract.listServiceUsers, async ({ query }) => ({
      status: 200,
      body: await this.serviceUsersService.listServiceUsers(query),
    }));
  }

  @AuditAction({ actionKey: SERVICE_USER_EVENTS.created.actionKey, ...SERVICE_USER_MANAGE_INTENT })
  @TsRestHandler(contract.createServiceUser)
  async createServiceUser() {
    return tsRestHandler(contract.createServiceUser, async ({ body }) => ({
      status: 201,
      body: await this.serviceUsersService.createServiceUser(body),
    }));
  }

  @AuditAction({ actionKey: SERVICE_USER_EVENTS.disabled.actionKey, ...SERVICE_USER_MANAGE_INTENT })
  @TsRestHandler(contract.disableServiceUser)
  async disableServiceUser() {
    return tsRestHandler(contract.disableServiceUser, async ({ params }) => ({
      status: 200,
      body: await this.serviceUsersService.disableServiceUser(params.serviceUserId),
    }));
  }

  @AuditAction({ actionKey: SERVICE_USER_EVENTS.enabled.actionKey, ...SERVICE_USER_MANAGE_INTENT })
  @TsRestHandler(contract.enableServiceUser)
  async enableServiceUser() {
    return tsRestHandler(contract.enableServiceUser, async ({ params }) => ({
      status: 200,
      body: await this.serviceUsersService.enableServiceUser(params.serviceUserId),
    }));
  }

  @AuditAction({ actionKey: SERVICE_USER_EVENTS.removed.actionKey, ...SERVICE_USER_MANAGE_INTENT })
  @TsRestHandler(contract.removeServiceUser)
  async removeServiceUser() {
    return tsRestHandler(contract.removeServiceUser, async ({ params }) => {
      await this.serviceUsersService.removeServiceUser(params.serviceUserId);
      return { status: 204, body: undefined };
    });
  }

  @AuditAction({ actionKey: SERVICE_USER_EVENTS.keyMinted.actionKey, ...SERVICE_USER_MANAGE_INTENT })
  @TsRestHandler(contract.mintServiceUserApiKey)
  @SecretResponse()
  async mintServiceUserApiKey() {
    return tsRestHandler(contract.mintServiceUserApiKey, async ({ params, body }) => ({
      status: 201,
      body: await this.serviceUsersService.mintServiceUserApiKey(params.serviceUserId, body),
    }));
  }

  @AuditAction({ actionKey: SERVICE_USER_EVENTS.keyRevoked.actionKey, ...SERVICE_USER_MANAGE_INTENT })
  @TsRestHandler(contract.revokeServiceUserApiKey)
  async revokeServiceUserApiKey() {
    return tsRestHandler(contract.revokeServiceUserApiKey, async ({ params }) => {
      await this.serviceUsersService.revokeServiceUserApiKey(params.serviceUserId, params.apiKeyId);
      return { status: 204, body: undefined };
    });
  }
}
