export const KIND_SERVER = 'server';
export const KIND_PDU = 'pdu';

// Scrape-interval tiers; the bridge parses TELEGRAF_INTERVAL_<TIER> and the manager renders per tier.
export type RenderGroup = 'icmp' | 'chassis_status' | 'sensors' | 'health' | 'inventory' | 'pdu_snmp';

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
  monitoring_tier?: 'full' | 'degraded' | 'unauthorized' | 'suspended';
  // True drops the device's credentialed sensor scrapes, leaving ICMP only (demoted).
  sensors_disabled?: boolean;
}
