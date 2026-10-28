import { z } from 'zod';

import { MONITORING_GROUPS } from './device-sensors/device-sensors.types';

export const deviceSensorsRequestSchema = z.object({
  device_id: z.string(),
  kind: z.enum(['server', 'cdu']).default('server'),
  group: z.enum(MONITORING_GROUPS).default('all'),
  job_id: z.string().nullish(),
});

export type DeviceSensorsRequest = z.infer<typeof deviceSensorsRequestSchema>;
