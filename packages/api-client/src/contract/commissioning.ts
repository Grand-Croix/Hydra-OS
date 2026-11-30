import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { ZoneBootReadinessSchema } from '../schemas/boot-readiness';
import {
  CommissioningActionResponseSchema,
  CommissioningBootTrailQuerySchema,
  CommissioningBootTrailResponseSchema,
  CommissioningDevicesRequestSchema,
  CommissioningDevicesResponseSchema,
  CommissioningEnrichRequestSchema,
  CommissioningEnrichResponseSchema,
  CommissioningEnrichStatusResponseSchema,
  CommissioningManagementSubnetsResponseSchema,
  CommissioningProgressResponseSchema,
  CommissioningRefreshEnrichmentRequestSchema,
  CommissioningRefreshEnrichmentResponseSchema,
  CommissioningRetryRequestSchema,
  CommissioningScanPollResponseSchema,
  CommissioningScanRequestSchema,
  CommissioningScanResponseSchema,
  CommissioningValidateRequestSchema,
  CommissioningValidateResponseSchema,
} from '../schemas/commissioning';
import { JobLogsQuerySchema, JobLogsResponseSchema } from '../schemas/job-logs';
import { LifecycleJobEventsResponseSchema, LifecycleJobSummarySchema } from '../schemas/jobs';
import { createPaginatedResponseSchema, PaginationQuerySchema } from '../schemas/pagination';
import { ErrorResponseSchema } from '../schemas/responses';
import { type RouteMetadata } from './metadata';
import { authedRoleGatedErrorResponses } from './responses';

const c = initContract();

const zoneParams = z.object({ zoneId: z.string().describe('Zone UUID to commission devices into') });
const deviceParams = z.object({
  zoneId: z.string().describe('Zone UUID to commission devices into'),
  deviceId: z.string().describe('Hydra OS Device UUID of the commissioning device (role=null)'),
});
const attemptParams = z.object({
  zoneId: z.string().describe('Zone UUID the enrich attempt ran in'),
  jobId: z
    .string()
    .uuid()
    .describe('Enrichment lifecycle job id of the attempt; the plan id the enrich endpoint returned'),
});

export const commissioningRoutes = c.router({
  scanZoneManagementSubnets: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/scan',
    pathParams: zoneParams,
    body: CommissioningScanRequestSchema,
    responses: {
      200: CommissioningScanResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: "Scan a zone's management subnets for new devices",
    description:
      'Fans out a network_scan saga to the zone controller for every MANAGEMENT prefix of the zone (or the supplied CIDR override) and returns a scan-session id to poll for aggregated results.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  listZoneManagementSubnets: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/management-subnets',
    pathParams: zoneParams,
    responses: {
      200: CommissioningManagementSubnetsResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: "List a zone's MANAGEMENT subnets",
    description:
      "Returns the zone's MANAGEMENT prefixes as normalized CIDR strings, for populating the commissioning scan-target selector.",
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  pollCommissioningScan: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/scan/:sessionId',
    pathParams: z.object({
      zoneId: z.string().describe('Zone UUID the scan belongs to'),
      sessionId: z.string().describe('Scan-session id returned by the scan request'),
    }),
    responses: {
      200: CommissioningScanPollResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Poll a network-scan session',
    description:
      'Aggregates per-subnet network_scan results for the session. While any subnet is still scanning it returns pending with one timed state per subnet; ' +
      'once every subnet has finished it returns the deduplicated set of newly discovered devices, the host counts, and the final state of each subnet with a registry reason for every failure.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  enrichCommissioningDevice: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/enrich',
    pathParams: zoneParams,
    body: CommissioningEnrichRequestSchema,
    responses: {
      200: CommissioningEnrichResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Enrich a scanned device via PXE',
    description:
      'Enqueues the enrich_via_pxe saga so the zone controller reboots the device into the discovery initrd, which writes NIC MAC/serials back to the discovery pending store.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  pollCommissioningEnrichment: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/enrich/:planId',
    pathParams: z.object({
      zoneId: z.string().describe('Zone UUID the device is being commissioned into'),
      planId: z.string().describe('Plan id returned by the enrich endpoint'),
    }),
    responses: {
      200: CommissioningEnrichStatusResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Poll the status of an enrich_via_pxe saga',
    description:
      'Reads an enrich attempt by its Enrichment lifecycle job id and reports whether enrichment is pending, complete, or failed (with the failure detail), so the UI can surface an error instead of spinning forever.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  cancelCommissioningEnrichment: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/enrich/:planId/cancel',
    pathParams: z.object({
      zoneId: z.string().describe('Zone UUID the device is being commissioned into'),
      planId: z.string().describe('Plan id returned by the enrich endpoint'),
    }),
    body: z.object({}).describe('No body'),
    responses: {
      200: CommissioningActionResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Cancel an in-flight enrich_via_pxe saga',
    description:
      'Cancels an enrich attempt by its Enrichment lifecycle job id: marks the zone controller saga plan cancelled and ' +
      'best-effort removes queued jobs from both the lifecycle and collection queues so a device that never booted ' +
      '`brokkr-live` stops being retried.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  refreshCommissioningEnrichment: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/enrich/refresh',
    pathParams: zoneParams,
    body: CommissioningRefreshEnrichmentRequestSchema,
    responses: {
      200: CommissioningRefreshEnrichmentResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Refresh enrichment data for scanned devices',
    description:
      'Re-reads the iPXE pending discovery store and returns the submitted devices with their NIC MAC/serial enrichment fields refreshed.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  validateCommissioning: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/validate',
    pathParams: zoneParams,
    body: CommissioningValidateRequestSchema,
    responses: {
      200: CommissioningValidateResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Validate IPMI credentials before commissioning',
    description:
      'Runs a power_status check per device against the zone controller to confirm the IPMI credentials work. Stateless — the per-device pass/fail result is tracked client-side until the operator commissions.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  commissionDevices: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/commission',
    pathParams: zoneParams,
    body: CommissioningDevicesRequestSchema,
    responses: {
      200: CommissioningDevicesResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Commission discovered devices',
    description:
      'Creates a role=null Hydra OS Device per device (the commissioning record — promoted to Server at Acknowledge) with IPMI/NIC interfaces and IPs, and enqueues the commission saga to the zone controller.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  getCommissioningProgress: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/progress',
    pathParams: zoneParams,
    responses: {
      200: CommissioningProgressResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Get commissioning progress for the current organization',
    description:
      'Returns the unacknowledged commissioning-progress records for the current organization, including per-step saga progress for in-flight devices.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  acknowledgeCommissioning: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/progress/:deviceId/acknowledge',
    pathParams: deviceParams,
    body: z.object({}).describe('No body'),
    responses: {
      200: CommissioningActionResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Acknowledge a qualified device (promote to Server)',
    description:
      'Promotes a qualified commissioning device from role=null to role=Server (claims the role + creates the Server row), removing it from the commissioning view.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  retryCommissioning: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/progress/:deviceId/retry',
    pathParams: deviceParams,
    body: CommissioningRetryRequestSchema,
    responses: {
      200: CommissioningActionResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Retry a failed commissioning',
    description:
      'Soft-deletes the failed commissioning device (tearing down its zone controller job + saga plans) and commissions a fresh one from the supplied device input — a Cancel followed by an Commission. BMC credentials must be re-supplied.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  retryCommissioningStep: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/progress/:deviceId/retry-step',
    pathParams: deviceParams,
    body: z.object({}).describe('No body — targets whichever saga step is currently failed'),
    responses: {
      200: CommissioningActionResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
      409: ErrorResponseSchema,
    },
    summary: 'Retry the failed saga step in-place',
    description:
      'Resets the single failed saga step to pending (clearing its error) and re-enqueues the saga so the zone controller resumes from that step. ' +
      'Unlike the full Retry (which soft-deletes and re-commissions), this preserves the device record and all prior completed steps.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  cancelCommissioning: {
    method: 'POST',
    path: '/zones/:zoneId/commissioning/progress/:deviceId/cancel',
    pathParams: deviceParams,
    body: z.object({}).describe('No body'),
    responses: {
      200: CommissioningActionResponseSchema,
      400: ErrorResponseSchema,
      401: ErrorResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Cancel an in-flight commissioning',
    description:
      'Soft-deletes the commissioning Device, its interfaces and their IP addresses, which frees the BMC IP for re-commissioning, and best-effort removes any queued BullMQ job and in-flight saga plans.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  getCommissioningPreflight: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/preflight',
    pathParams: zoneParams,
    responses: { ...authedRoleGatedErrorResponses, 200: ZoneBootReadinessSchema, 404: ErrorResponseSchema },
    summary: 'Evaluate whether a zone can network-boot a machine',
    description:
      'Reads the DHCP standby health of every zone controller in the zone and checks every prefix a network boot can land on, so the zone findings, PXE-105 and PXE-117 among them, are known before any machine is enriched. Requires device:create and ownership of the zone.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  getCommissioningBootTrail: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/boot-trail',
    pathParams: zoneParams,
    query: CommissioningBootTrailQuerySchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      200: CommissioningBootTrailResponseSchema,
      404: ErrorResponseSchema,
    },
    summary: 'Read the PXE and iPXE trail for a machine with no Device row',
    description:
      'Resolves the PXE MAC from the query candidates and the iPXE pending record the BMC address names, then reads the zone controller markers for it, including what the zone controller recorded after the chain fetch. Requires device:create and ownership of the zone.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  listCommissioningAttempts: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/attempts',
    pathParams: zoneParams,
    query: PaginationQuerySchema,
    responses: {
      ...authedRoleGatedErrorResponses,
      200: createPaginatedResponseSchema(LifecycleJobSummarySchema),
      404: ErrorResponseSchema,
    },
    summary: 'List the enrich attempts of a zone',
    description:
      'Returns the enrichment lifecycle jobs of the zone as a paginated history, newest first, in the same shape as the device job history. Requires device:create and ownership of the zone.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  listCommissioningAttemptEvents: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/attempts/:jobId/events',
    pathParams: attemptParams,
    responses: { ...authedRoleGatedErrorResponses, 200: LifecycleJobEventsResponseSchema, 404: ErrorResponseSchema },
    summary: 'List the step events recorded for one enrich attempt',
    description:
      'Returns the saga step events the zone controller reported for one enrichment job of the zone, oldest first, capped at 500 with a truncated flag. Requires device:create and ownership of the zone; a job of another zone is not found.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },

  getCommissioningAttemptLogs: {
    method: 'GET',
    path: '/zones/:zoneId/commissioning/attempts/:jobId/logs',
    pathParams: attemptParams,
    query: JobLogsQuerySchema,
    responses: { ...authedRoleGatedErrorResponses, 200: JobLogsResponseSchema, 404: ErrorResponseSchema },
    summary: 'Get the log entries streamed for one enrich attempt',
    description:
      'Returns the log entries the zone controller and hub streamed for one enrichment job of the zone, in stream order with stream-ID cursor pagination. Requires device:create and ownership of the zone; a job of another zone is not found.',
    metadata: { visibility: 'public' } satisfies RouteMetadata,
  },
});
