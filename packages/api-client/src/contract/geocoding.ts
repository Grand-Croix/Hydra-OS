import { initContract } from '@ts-rest/core';
import {
  GeocodingResolvedAddressSchema,
  GeocodingResolveQuerySchema,
  GeocodingStatusSchema,
  GeocodingSuggestionsQuerySchema,
  GeocodingSuggestionsResponseSchema,
} from '../schemas/geocoding';
import { ErrorResponseSchema } from '../schemas/responses';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses } from './responses';

const c = initContract();

export const geocodingRoutes = c.router({
  getGeocodingStatus: {
    method: 'GET',
    path: '/geocoding/status',
    responses: { ...authedErrorResponses, 200: GeocodingStatusSchema },
    summary: 'Get the geocoder status',
    description:
      'Reports whether a geocoder plugin is bound on this hub, and the credit its terms require under the suggestions. The address search on the zone forms renders nothing when none is bound.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  getGeocodingSuggestions: {
    method: 'GET',
    path: '/geocoding/suggestions',
    query: GeocodingSuggestionsQuerySchema,
    responses: {
      ...authedErrorResponses,
      200: GeocodingSuggestionsResponseSchema,
      404: ErrorResponseSchema,
      502: ErrorResponseSchema,
    },
    summary: 'Search address suggestions',
    description:
      'Asks the bound geocoder for address suggestions for a partial query. The provider key stays on the hub. Answers 404 when no geocoder is bound.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
  resolveGeocodingSuggestion: {
    method: 'GET',
    path: '/geocoding/resolve',
    query: GeocodingResolveQuerySchema,
    responses: {
      ...authedErrorResponses,
      200: GeocodingResolvedAddressSchema,
      404: ErrorResponseSchema,
      502: ErrorResponseSchema,
    },
    summary: 'Resolve a picked address suggestion',
    description:
      'Asks the bound geocoder for the address parts of a picked suggestion, such as the timezone or the full address. Answers 404 when no geocoder is bound.',
    metadata: { visibility: 'internal' } satisfies RouteMetadata,
  },
});
