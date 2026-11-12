import { z } from 'zod';
import { StatusTransitionType } from './transitions';

export const DEVICE_STATUS_EFFECTS_QUEUE = 'device-status-effects';

export const STATUS_TRANSITION_JOB = 'status-transition';

export const StatusTransitionJobSchema = z.object({
  deviceId: z.string().uuid().describe('UUID of the Device whose status changed.'),
  transition: z
    .nativeEnum(StatusTransitionType)
    .describe('The named transition that fired (drives which notification handler runs).'),
  fromStatus: z.string().nullable().describe('Prior DeviceStatus value (informational; for logging only).'),
  toStatus: z.string().nullable().describe('New DeviceStatus value (informational; for logging only).'),
  // Optional so jobs queued before these fields existed still parse.
  cause: z
    .object({
      jobId: z.string().describe('LifecycleJob or legacy Job id whose outcome the status write recorded.'),
      revert: z
        .literal(true)
        .optional()
        .describe('Set by a lifecycle revert; notification handlers skip the transition.'),
    })
    .nullable()
    .optional()
    .describe('Job that caused the transition, captured at write time; null when the writer named none.'),
  occurredAt: z.string().datetime().optional().describe('ISO-8601 time the transition was written.'),
});

export type StatusTransitionJob = z.infer<typeof StatusTransitionJobSchema>;
