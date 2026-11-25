import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import {
  RackBrushListResponseSchema,
  RackBrushSchema,
  RackBrushesQuerySchema,
  UpdateRackBrushRequestSchema,
} from '../schemas/rack-brushes';
import { ErrorResponseSchema } from '../schemas/responses';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses } from './responses';

const c = initContract();

const DeviceIdParamSchema = z.object({
  deviceId: z.string().uuid(),
});

export const rackBrushRoutes = c.router({
  listRackBrushes: {
    method: 'GET',
    path: '/rack-brushes',
    query: RackBrushesQuerySchema,
    responses: { ...authedErrorResponses, 200: RackBrushListResponseSchema },
    summary: 'List rack brushes',
    description:
      'Returns a paginated list of rack-brush-role devices. Supports `page`/`pageSize`/`sort`/`search`, the shared device filters (zone, rack, model, manufacturer, status, tags, unracked), and a `decommissioned` flag to list soft-deleted ones instead.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  getRackBrushById: {
    method: 'GET',
    path: '/rack-brushes/:deviceId',
    pathParams: DeviceIdParamSchema,
    responses: { ...authedErrorResponses, 200: RackBrushSchema, 404: ErrorResponseSchema },
    summary: 'Get rack brush by device ID',
    description: 'Returns a single rack-brush-role device by its Device UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  updateRackBrush: {
    method: 'PATCH',
    path: '/rack-brushes/:deviceId',
    pathParams: DeviceIdParamSchema,
    body: UpdateRackBrushRequestSchema,
    responses: {
      ...authedErrorResponses,
      200: RackBrushSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update rack brush',
    description:
      'Updates the editable fields of a rack-brush-role device by its Device UUID. Accepts the shared device fields (name, serials, asset tag, status, model, zone) alongside the role fields; a serial or asset tag already on another live device returns 409.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  decommissionRackBrush: {
    method: 'DELETE',
    path: '/rack-brushes/:deviceId',
    pathParams: DeviceIdParamSchema,
    body: z.object({}).optional(),
    responses: { ...authedErrorResponses, 204: z.void(), 404: ErrorResponseSchema },
    summary: 'Decommission rack brush',
    description: 'Decommissions (soft-deletes) a rack-brush-role device by its Device UUID.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
});
