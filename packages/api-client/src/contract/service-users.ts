import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { createPaginatedResponseSchema } from '../schemas/pagination';
import { ErrorResponseSchema } from '../schemas/responses';
import {
  CreateServiceUserRequestSchema,
  MintedServiceUserApiKeySchema,
  MintServiceUserApiKeyRequestSchema,
  ServiceUserApiKeyParamsSchema,
  ServiceUserIdParamsSchema,
  ServiceUserSchema,
  ServiceUsersQuerySchema,
} from '../schemas/service-users';
import { type RouteMetadata } from './metadata';
import { authedRoleGatedErrorResponses } from './responses';

const c = initContract();

export const serviceUsersRoutes = c.router({
  listServiceUsers: {
    method: 'GET',
    path: '/organizations/service-users',
    query: ServiceUsersQuerySchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      200: createPaginatedResponseSchema(ServiceUserSchema),
    },
    summary: 'List service users for the active organization',
    description:
      'Returns a paginated list of the active organization’s service users with each one’s role, disabled flag, creation date and active API keys. Requires service-user:read. Search matches the service user name.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  createServiceUser: {
    method: 'POST',
    path: '/organizations/service-users',
    body: CreateServiceUserRequestSchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      201: ServiceUserSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Create a service user in the active organization',
    description:
      'Creates a non-interactive identity with no password, two-factor or session, and makes it a member of the active organization with the given role. The role must be one the caller could assign to a person. Requires service-user:manage and a browser session; API keys are rejected.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  disableServiceUser: {
    method: 'POST',
    path: '/organizations/service-users/:serviceUserId/disable',
    pathParams: ServiceUserIdParamsSchema,
    body: z.object({}).optional(),
    responses: {
      ...authedRoleGatedErrorResponses,
      200: ServiceUserSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Disable a service user',
    description:
      'Disables a service user of the active organization. Requests authenticated with any of its API keys fail until the service user is enabled again. Requires service-user:manage and a browser session; API keys are rejected.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  enableServiceUser: {
    method: 'POST',
    path: '/organizations/service-users/:serviceUserId/enable',
    pathParams: ServiceUserIdParamsSchema,
    body: z.object({}).optional(),
    responses: {
      ...authedRoleGatedErrorResponses,
      200: ServiceUserSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Enable a service user',
    description:
      'Re-enables a service user that the organization disabled; its unexpired API keys authenticate again. The caller must hold every permission of the service user’s role, and a service user disabled by the platform or by an earlier hub release answers 409. Requires service-user:manage and a browser session; API keys are rejected.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  removeServiceUser: {
    method: 'DELETE',
    path: '/organizations/service-users/:serviceUserId',
    pathParams: ServiceUserIdParamsSchema,
    body: z.object({}).optional(),
    responses: {
      ...authedRoleGatedErrorResponses,
      204: z.void(),
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Remove a service user',
    description:
      'Removes a service user from the active organization: its membership ends, it is disabled and its API keys are deleted. The record is kept for the audit trail and cannot be restored. The platform-managed automation service user answers 409. Requires service-user:manage and a browser session; API keys are rejected.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  mintServiceUserApiKey: {
    method: 'POST',
    path: '/organizations/service-users/:serviceUserId/api-keys',
    pathParams: ServiceUserIdParamsSchema,
    body: MintServiceUserApiKeyRequestSchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      201: MintedServiceUserApiKeySchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Mint an API key for a service user',
    description:
      'Mints an API key owned by a service user of the active organization. The scope must be non-empty, delegable, and held by both the caller and the service user’s role. The full key value is returned once and cannot be retrieved again. Requires service-user:manage and a browser session; API keys are rejected.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  revokeServiceUserApiKey: {
    method: 'DELETE',
    path: '/organizations/service-users/:serviceUserId/api-keys/:apiKeyId',
    pathParams: ServiceUserApiKeyParamsSchema,
    body: z.object({}).optional(),
    responses: {
      ...authedRoleGatedErrorResponses,
      204: z.void(),
      404: ErrorResponseSchema,
    },
    summary: 'Revoke a service user API key',
    description:
      'Permanently deletes an API key owned by a service user of the active organization. Requests using the key fail immediately. Requires service-user:manage and a browser session; API keys are rejected.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
});
