import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { ErrorResponseSchema } from '../schemas/responses';
import {
  ZoneTelemetryDevicePauseSchema,
  ZoneTelemetryDeviceSchema,
  ZoneTelemetryDevicesQuerySchema,
  ZoneTelemetryDevicesResponseSchema,
  ZoneTelemetrySettingsResponseSchema,
  ZoneTelemetrySettingsSchema,
} from '../schemas/zone-telemetry-settings';
import { type RouteMetadata } from './metadata';
import { authedErrorResponses } from './responses';

const c = initContract();

export const zoneTelemetrySettingsRoutes = c.router({
  getZoneTelemetrySettings: {
    method: 'GET',
    path: '/zones/:zoneId/telemetry-settings',
    pathParams: z.object({ zoneId: z.string() }),
    responses: {
      ...authedErrorResponses,
      200: ZoneTelemetrySettingsResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Get zone telemetry settings',
    description:
      'Returns the zone-level telegraf intervals, timeouts and addendum, with the defaults used for unset values. Delivered to zone controllers via a Redis config atom.',
    metadata: { visibility: 'public' } as RouteMetadata,
  },

  updateZoneTelemetrySettings: {
    method: 'PUT',
    path: '/zones/:zoneId/telemetry-settings',
    pathParams: z.object({ zoneId: z.string() }),
    body: ZoneTelemetrySettingsSchema,
    responses: {
      ...authedErrorResponses,
      200: ZoneTelemetrySettingsResponseSchema,
      400: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Update zone telemetry settings',
    description:
      'Replaces the zone-level telegraf settings and republishes the config atom. The addendum is validated against the input allowlist and rejected with the reasons on failure.',
    metadata: { visibility: 'public' } as RouteMetadata,
  },

  listZoneTelemetryDevices: {
    method: 'GET',
    path: '/zones/:zoneId/telemetry-settings/devices',
    pathParams: z.object({ zoneId: z.string() }),
    query: ZoneTelemetryDevicesQuerySchema,
    responses: {
      ...authedErrorResponses,
      200: ZoneTelemetryDevicesResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'List zone devices with their collection state',
    description:
      'Returns up to 100 collected devices in the zone matching the filters, by role then name, with the collection state the owning zone controller last reported and per-role state counts.',
    metadata: { visibility: 'public' } as RouteMetadata,
  },

  updateZoneTelemetryDevice: {
    method: 'PUT',
    path: '/zones/:zoneId/telemetry-settings/devices/:deviceId',
    pathParams: z.object({ zoneId: z.string(), deviceId: z.string() }),
    body: ZoneTelemetryDevicePauseSchema,
    responses: {
      ...authedErrorResponses,
      200: ZoneTelemetryDeviceSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Pause or resume monitoring for a device',
    description:
      'Sets whether the zone telegraf collects metrics for this device and republishes the zone config atom.',
    metadata: { visibility: 'public' } as RouteMetadata,
  },
});
