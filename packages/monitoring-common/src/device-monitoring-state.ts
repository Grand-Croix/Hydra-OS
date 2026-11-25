import { z } from 'zod';

import { MONITORING_TIERS } from './monitoring-tier';

// zone-controller-written, zone-prefixed like every zone controller key; the hub reads `{zoneId}:device:{id}:monitoring-state`
export const deviceMonitoringStateKey = (deviceId: string): string => `device:${deviceId}:monitoring-state`;

// default TTL; the zone controller refreshes unchanged states more often, so a missing key means none collects the device
export const DEVICE_MONITORING_STATE_TTL_SECONDS = 900;

export const deviceMonitoringStateSchema = z.object({
  tier: z.enum(MONITORING_TIERS),
  // epoch ms the device entered this tier
  since: z.number().int(),
});
export type DeviceMonitoringState = z.infer<typeof deviceMonitoringStateSchema>;

// telegraf-manager's GET /api/monitoring/device/states body, read by the zone controller to mirror tiers into redis
export const managerDeviceStatesResponseSchema = z.object({ devices: z.record(z.enum(MONITORING_TIERS)) });
export type ManagerDeviceStatesResponse = z.infer<typeof managerDeviceStatesResponseSchema>;
