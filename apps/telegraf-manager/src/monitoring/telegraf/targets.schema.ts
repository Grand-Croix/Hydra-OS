import { z } from 'zod';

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
});

// PUT /api/targets/:deviceId carries the descriptor sans device_id (the path is authoritative).
export const targetUpsertBodySchema = targetDeviceSchema.omit({ device_id: true });

// PUT /api/targets carries the full owned set for a reconcile/bootstrap replace.
export const targetsSnapshotSchema = z.object({ devices: z.array(targetDeviceSchema) });
