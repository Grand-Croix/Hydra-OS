import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import {
  PatchPanelListResponseSchema,
  PatchPanelSchema,
  PatchPanelsQuerySchema,
  UpdatePatchPanelRequestSchema,
} from '../schemas/patch-panels';
import { ErrorResponseSchema } from '../schemas/responses';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses } from './responses';

const c = initContract();

const DeviceIdParamSchema = z.object({
  deviceId: z.string().uuid(),
});

export const patchPanelRoutes = c.router({
  listPatchPanels: {
    method: 'GET',
    path: '/patch-panels',
    query: PatchPanelsQuerySchema,
    responses: { ...authedErrorResponses, 200: PatchPanelListResponseSchema },
    summary: 'List patch panels',
    description:
      'Returns a paginated list of patch-panel-role devices. Supports `page`/`pageSize`/`sort`/`search`, the shared device filters (zone, rack, model, manufacturer, status, tags, unracked), and a `decommissioned` flag to list soft-deleted ones instead.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  getPatchPanelById: {
    method: 'GET',
    path: '/patch-panels/:deviceId',
    pathParams: DeviceIdParamSchema,
    responses: { ...authedErrorResponses, 200: PatchPanelSchema, 404: ErrorResponseSchema },
    summary: 'Get patch panel by device ID',
    description: 'Returns a single patch-panel-role device by its Device UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  updatePatchPanel: {
    method: 'PATCH',
    path: '/patch-panels/:deviceId',
    pathParams: DeviceIdParamSchema,
    body: UpdatePatchPanelRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: PatchPanelSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update patch panel',
    description:
      'Updates the editable fields of a patch-panel-role device by its Device UUID. Accepts the shared device fields (name, serials, asset tag, status, model, zone) alongside the role fields; a serial or asset tag already on another live device returns 409.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  decommissionPatchPanel: {
    method: 'DELETE',
    path: '/patch-panels/:deviceId',
    pathParams: DeviceIdParamSchema,
    body: z.object({}).optional(),
    responses: { ...authedErrorResponses, 204: z.void(), 404: ErrorResponseSchema, 422: ErrorResponseSchema },
    summary: 'Decommission patch panel',
    description:
      'Decommissions (soft-deletes) a patch-panel-role device by its Device UUID. Returns 422 while any front or rear port still has a connected cable.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
});
