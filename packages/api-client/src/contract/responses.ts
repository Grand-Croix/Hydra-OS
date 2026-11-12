import { ErrorResponseSchema } from '../schemas/responses';

/** Spread into every route behind UnifiedIdentityGuard; genuinely @Public() routes must NOT spread these. */
export const authedErrorResponses = {
  401: ErrorResponseSchema,
} as const;

export const authedRoleGatedErrorResponses = {
  401: ErrorResponseSchema,
  403: ErrorResponseSchema,
} as const;

/** Delete routes taking `?force=true`: 409 while the record is in use, 403 when a forced delete lacks a permission it needs. */
export const forceDeleteErrorResponses = {
  ...authedRoleGatedErrorResponses,
  404: ErrorResponseSchema,
  409: ErrorResponseSchema,
} as const;

export const MAINTENANCE_WINDOW_409_DESCRIPTION =
  'Conflict, including a device inside an active maintenance window (its own or its zone’s); the message carries the window’s customer-facing text.';

/** Spread into routes whose handler reaches a `MaintenanceGatedAction` (./maintenance-gate); replaces any route-local 409. */
export const maintenanceGatedErrorResponses = {
  409: ErrorResponseSchema.describe(MAINTENANCE_WINDOW_409_DESCRIPTION),
} as const;
