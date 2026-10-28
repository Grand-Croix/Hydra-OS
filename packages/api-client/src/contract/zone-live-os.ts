import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { ErrorResponseSchema } from '../schemas/responses';
import { UpdateZoneLiveOsSchema, ZoneLiveOsSchema } from '../schemas/zone-live-os';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses } from './responses';

const c = initContract();

export const zoneLiveOsRoutes = c.router({
  getZoneLiveOs: {
    method: 'GET',
    path: '/zones/:zoneId/live-os',
    pathParams: z.object({ zoneId: z.string() }),
    responses: { ...authedErrorResponses, 200: ZoneLiveOsSchema, 404: ErrorResponseSchema },
    summary: 'Get the zone live OS',
    description:
      "Returns the live OS layer this zone's servers boot when they have none of their own, the platform default and the live OS layers to choose from.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  updateZoneLiveOs: {
    method: 'PUT',
    path: '/zones/:zoneId/live-os',
    pathParams: z.object({ zoneId: z.string() }),
    body: UpdateZoneLiveOsSchema,
    responses: {
      ...authedErrorResponses,
      200: ZoneLiveOsSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Set the zone live OS',
    description:
      "Sets or clears the zone's live OS default and republishes the device records of the zone's servers that have no live OS of their own.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
});
