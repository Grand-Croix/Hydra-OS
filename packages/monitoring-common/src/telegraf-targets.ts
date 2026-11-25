import { z } from 'zod';

import { SWITCH_NOS } from './infra-targets';
import { MONITORING_TIERS } from './monitoring-tier';
import { snmpV3ParamsSchema } from './snmp-credentials';

// The descriptor the zone controller pushes to telegraf-manager for each device it owns. Both apps derive their
// device type from this schema, so a field added on one side cannot be dropped silently on the other.
export const targetDeviceSchema = z.object({
  device_id: z.string().min(1),
  kind: z.string().optional(),
  pdu_profile: z.string().nullish(),
  bmc_ip: z.string().nullish(),
  // ICMP families the device has an address for; absent renders all
  address_families: z.array(z.string()).optional(),
  // family -> IP the zone controller resolved, so telegraf pings the device directly
  icmp_addresses: z.record(z.string()).optional(),
  // throttle tier from the zone controller's live OOB outcomes
  monitoring_tier: z.enum(MONITORING_TIERS).optional(),
  // pdu or switch usm parameters; the passphrases travel through the manager's secret store instead
  snmp_v3: snmpV3ParamsSchema.nullish(),
  // per-device v2c community, rendered inline since telegraf takes no secret reference for it
  snmp_community: z.string().min(1).nullish(),
  // switch os profile; null for a switch whose os has no snmp profile
  switch_nos: z.enum(SWITCH_NOS).nullish(),
  // the hub's Device.internalName, the series' hostname; a device without one is not rendered
  internal_name: z.string().nullish(),
  // bumped when the zone controller hears of a change to the device, so the manager drops the secrets it cached
  // even when nothing else here moved (a v3 passphrase rotation changes no other field)
  secrets_rev: z.number().int().nonnegative().optional(),
});
export type TargetDevice = z.infer<typeof targetDeviceSchema>;

// PUT /api/targets/:deviceId carries the descriptor sans device_id (the path is authoritative).
export const targetUpsertBodySchema = targetDeviceSchema.omit({ device_id: true });

// PUT /api/targets carries the full owned set for a reconcile/bootstrap replace, plus the zone's
// telegraf settings when the zone controller could read them (parsed separately so a bad atom can't block targets).
export const targetsSnapshotSchema = z.object({
  devices: z.array(targetDeviceSchema),
  zone_config: z.unknown().optional(),
});
