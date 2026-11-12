import { snmpV3ParamsSchema } from '@repo/monitoring-common';
import { z } from 'zod';

import { SWITCH_NOS } from '@repo/monitoring-common';

// The descriptor the bridge pushes per owned device — same shape the owned-devices endpoint returned
// when this was a pull, so the renderer is unchanged.
export const targetDeviceSchema = z.object({
  device_id: z.string().min(1),
  kind: z.string().optional(),
  pdu_profile: z.string().nullish(),
  bmc_ip: z.string().nullish(),
  address_families: z.array(z.string()).optional(),
  icmp_addresses: z.record(z.string()).optional(),
  monitoring_tier: z.enum(['full', 'degraded', 'unauthorized', 'suspended']).optional(),
  snmp_v3: snmpV3ParamsSchema.nullish(),
  snmp_community: z.string().min(1).nullish(),
  switch_nos: z.enum(SWITCH_NOS).nullish(),
  internal_name: z.string().nullish(),
});

// PUT /api/targets/:deviceId carries the descriptor sans device_id (the path is authoritative).
export const targetUpsertBodySchema = targetDeviceSchema.omit({ device_id: true });

// PUT /api/targets carries the full owned set for a reconcile/bootstrap replace, plus the zone's
// telegraf settings when the bridge could read them (parsed separately so a bad atom can't block targets).
export const targetsSnapshotSchema = z.object({
  devices: z.array(targetDeviceSchema),
  zone_config: z.unknown().optional(),
});
