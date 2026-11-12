import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import {
  CreateRegionRequestSchema,
  DcimRegionSchema,
  RegionListQuerySchema,
  RegionListResponseSchema,
  UpdateRegionRequestSchema,
} from '../schemas/regions';
import { ErrorResponseSchema } from '../schemas/responses';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses, authedRoleGatedErrorResponses } from './responses';

const c = initContract();

const IdParamSchema = z.object({ id: z.string().uuid() });

export const regionsRoutes = c.router({
  listRegions: {
    method: 'GET',
    path: '/regions',
    query: RegionListQuerySchema,
    responses: { ...authedErrorResponses, 200: RegionListResponseSchema },
    summary: 'List geographic regions',
    description:
      "Returns a paginated list of geographic regions with each region's boundary (GeoJSON MultiPolygon) and its zone count. Zones are assigned to a region by point-in-polygon of the zone's primary-address coordinates.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  getRegion: {
    method: 'GET',
    path: '/regions/:id',
    pathParams: IdParamSchema,
    responses: { ...authedErrorResponses, 200: DcimRegionSchema, 404: ErrorResponseSchema },
    summary: 'Get region by ID',
    description: 'Returns a single geographic region by its UUID together with its boundary and zone count.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
  createRegion: {
    method: 'POST',
    path: '/regions',
    body: CreateRegionRequestSchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      201: DcimRegionSchema,
      400: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Create region',
    description:
      'Creates a geographic region and re-assigns every zone by point-in-polygon. Instance operators only. The slug is derived from the name unless supplied; names and slugs are unique.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  updateRegion: {
    method: 'PATCH',
    path: '/regions/:id',
    pathParams: IdParamSchema,
    body: UpdateRegionRequestSchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      200: DcimRegionSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Update region',
    description:
      'Updates a region by its UUID. Instance operators only. Changing the boundary, centroid or priority re-assigns every zone; renaming without an explicit slug re-derives the slug.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  deleteRegion: {
    method: 'DELETE',
    path: '/regions/:id',
    pathParams: IdParamSchema,
    body: z.object({}).optional(),
    responses: {
      ...authedRoleGatedErrorResponses,
      204: z.void(),
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Delete region',
    description:
      'Deletes a region by its UUID. Instance operators only. Fails with 409 while zones are still assigned to it.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
});
