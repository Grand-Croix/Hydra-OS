import { API_PREFIX, type RouteMetadata } from '@hydrahost/plugin-sdk';
import { initContract } from '@ts-rest/core';
import { z } from 'zod';

import { HydraConnectErrorSchema, HydraConnectStatusSchema } from './api-schemas';

const c = initContract();

const internal = { visibility: 'internal' } satisfies RouteMetadata;

export const contractFragment = c.router(
  {
    hydraConnectGetStatus: {
      method: 'GET',
      path: '/plugins/hydra-connect/status',
      responses: { 401: HydraConnectErrorSchema, 403: HydraConnectErrorSchema, 200: HydraConnectStatusSchema },
      metadata: internal,
      summary: 'Get the Hydra Connect usage-reporting status',
      description:
        'Returns whether this hub reports anonymous usage events to Hydra Connect, its install id, its last accepted heartbeat and event, any update notice, and when an operator dismissed the usage-data notice. Requires hydra-connect:read as an instance operator.',
    },
    hydraConnectDismissUsageNotice: {
      method: 'POST',
      path: '/plugins/hydra-connect/usage-notice/dismiss',
      body: z.object({}).strict(),
      responses: { 401: HydraConnectErrorSchema, 403: HydraConnectErrorSchema, 200: HydraConnectStatusSchema },
      metadata: internal,
      summary: 'Dismiss the usage-data notice for every operator',
      description:
        'Hides the usage-data banner for every instance operator and writes the dismissal to the event log; a repeat call changes nothing. Requires a session with hydra-connect:read as an instance operator.',
    },
  },
  { pathPrefix: API_PREFIX },
);
