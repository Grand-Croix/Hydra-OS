import { initContract } from '@ts-rest/core';
import { z } from 'zod';

import { createPaginatedResponseSchema, PaginationQuerySchema } from '../schemas/pagination';
import { ErrorResponseSchema } from '../schemas/responses';
import {
  StackGraphSchema,
  StackMutationResponseSchema,
  StackProvisioningResponseSchema,
  StackRemoveResponseSchema,
  StackSubmitSchema,
  StackSummarySchema,
  ValidationResultSchema,
} from '../schemas/stack';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses, authedRoleGatedErrorResponses } from './responses';

const c = initContract();

const StackIdParamSchema = z.object({
  id: z.string().describe('Stack uid.'),
});

export const stackRoutes = c.router({
  getStacks: {
    method: 'GET',
    path: '/stacks',
    query: PaginationQuerySchema,
    responses: { ...authedErrorResponses, 200: createPaginatedResponseSchema(StackSummarySchema) },
    summary: 'List Stacks',
    description: 'Returns a paginated list of Stacks belonging to the current organization.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  getStackById: {
    method: 'GET',
    path: '/stacks/:id',
    pathParams: StackIdParamSchema,
    responses: { ...authedErrorResponses, 200: StackGraphSchema, 404: ErrorResponseSchema },
    summary: 'Get a Stack',
    description:
      'Returns the live execution graph and per-target status for one Stack owned by the current organization.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  getStackGraph: {
    method: 'GET',
    path: '/stacks/:id/graph',
    pathParams: StackIdParamSchema,
    responses: { ...authedErrorResponses, 200: StackGraphSchema, 404: ErrorResponseSchema },
    summary: 'Get a Stack graph',
    description: 'Alias of getStackById — returns the live execution graph for one Stack.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  createStack: {
    method: 'POST',
    path: '/stacks',
    body: StackSubmitSchema,
    responses: { ...authedRoleGatedErrorResponses, 201: StackGraphSchema, 400: ErrorResponseSchema },
    summary: 'Create a Stack',
    description:
      'Admits (validates then begins reconciling) a new Stack for the current organization, from YAML, an OCI image ref, or a parsed spec.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  validateStack: {
    method: 'POST',
    path: '/stacks/validate',
    body: StackSubmitSchema,
    responses: { ...authedRoleGatedErrorResponses, 200: ValidationResultSchema, 400: ErrorResponseSchema },
    summary: 'Validate a Stack',
    description:
      'Runs structural + semantic validation on a Stack spec without admitting it. Powers the pre-submit Validate button.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  deleteStack: {
    method: 'DELETE',
    path: '/stacks/:id',
    pathParams: StackIdParamSchema,
    body: z.object({}),
    responses: { ...authedErrorResponses, 200: StackRemoveResponseSchema, 404: ErrorResponseSchema },
    summary: 'Delete a Stack',
    description: 'Tears down the Stack in reverse role order, soft-deletes it and releases its hosts.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  pauseStack: {
    method: 'POST',
    path: '/stacks/:id/pause',
    pathParams: StackIdParamSchema,
    body: z.object({}),
    responses: { ...authedErrorResponses, 200: StackMutationResponseSchema, 404: ErrorResponseSchema },
    summary: 'Pause a Stack',
    description: 'Suspends reconciliation without dropping desired state.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  resumeStack: {
    method: 'POST',
    path: '/stacks/:id/resume',
    pathParams: StackIdParamSchema,
    body: z.object({}),
    responses: { ...authedErrorResponses, 200: StackMutationResponseSchema, 404: ErrorResponseSchema },
    summary: 'Resume a Stack',
    description: 'Resumes reconciliation of a paused Stack.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },

  getStackProvisioning: {
    method: 'GET',
    path: '/stacks/:id/provisioning',
    pathParams: StackIdParamSchema,
    responses: { ...authedErrorResponses, 200: StackProvisioningResponseSchema, 404: ErrorResponseSchema },
    summary: 'Get Stack provisioning state',
    description: 'Per-host provisioning state (requested / ok / failed) for a Stack.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
});
