import type { MonitoringTier, SnmpV3Params, SwitchNos, TelegrafIntervalGroup } from '@repo/monitoring-common';

export const KIND_SERVER = 'server';
export const KIND_PDU = 'pdu';

// Scrape-interval tiers; the bridge parses TELEGRAF_INTERVAL_<TIER> and the manager renders per tier.
export type RenderGroup = TelegrafIntervalGroup;

export interface OwnedDevice {
  device_id: string;
  kind?: string;
  pdu_profile?: string | null;
  bmc_ip?: string | null;
  // ICMP families the device has an address for; undefined means all.
  address_families?: readonly string[];
  // family -> IP the bridge resolved, for the manager's native telegraf ping.
  icmp_addresses?: Record<string, string>;
  // Throttle tier from the bridge's live OOB outcomes.
  monitoring_tier?: MonitoringTier;
  // True drops the device's credentialed sensor scrapes, leaving ICMP only (demoted).
  sensors_disabled?: boolean;
  // set for pdus and switches with an snmp v3 secret
  snmp_v3?: SnmpV3Params | null;
  // a per-device v2c community, rendered inline since telegraf takes no secret reference for it
  snmp_community?: string | null;
  // the hub's Device.internalName, which telemetry uses as hostname/instance
  internal_name?: string | null;
  // switch os profile; null for a switch whose os has no snmp profile
  switch_nos?: SwitchNos | null;
}
