import { deviceRedisKeys } from '@repo/device-domain';
import { jobRedisKeys } from '@repo/lifecycle';

export const REDIS_KEYS = {
  zctrlInstance: (zoneId: string, instanceId?: string) => `${zoneId}:bridge:instance:${instanceId ?? '*'}`,

  zctrlInstanceScanAll: '*:bridge:instance:*',

  discoveryPending: (prefix?: string) => `${prefix ?? '*'}:discovery:pending:*`,

  deviceTokenLastUsed: (tokenId: string) => `device-token:${tokenId}:last-used`,

  sagaPlan: (zoneUuid: string) => `${zoneUuid}:bridge:jobs:plan:*`,

  sagaPlanById: (zoneUuid: string, planId: string) => `${zoneUuid}:bridge:jobs:plan:${planId}`,

  solLogs: jobRedisKeys.solLogs,

  jobLogs: jobRedisKeys.jobLogs,

  stackReconcileLeader: 'stack:reconcile:leader',

  stackGraph: (organizationId: string, stackId: string) => `stack:graph:${organizationId}:${stackId}`,
};

export const serverToken = (deviceId: string): string => `device:${deviceId}:server_token`;

export const deployToken = (deviceId: string): string => `device:${deviceId}:deploy_token`;

export const ipxeUrl = (deviceId: string): string => `device:${deviceId}:config:ipxe_url`;

export const TTL_IPXE_URL_SECONDS = 60 * 60;

export type DeviceLookupKind = 'mac' | 'ipmi_mac' | 'system_uuid' | 'serial' | 'chassis_serial' | 'board_serial';

export const deviceRecord = (id: string): string => `device:${id}:device_record`;

export { deviceTelemetry } from '@repo/lifecycle';

export const devicePointers = (id: string): string => `device:${id}:pointers`;

export const deviceLookup = (kind: DeviceLookupKind, value: string): string =>
  `device:lookup:${kind}:${normalizeLookupValue(kind, value)}`;

function normalizeLookupValue(kind: DeviceLookupKind, value: string): string {
  const lower = value.toLowerCase();
  if (kind === 'mac' || kind === 'ipmi_mac') {
    return lower.replace(/:/g, '-');
  }
  return lower;
}

export type NetplanPhase = 'live' | 'deploy';

export const netplanConfig = (deviceId: string, phase: NetplanPhase): string =>
  `device:${deviceId}:config:netplan:${phase}`;

export const NETPLAN_LIVE_TTL_SECONDS = 20 * 60;

export const NETPLAN_LOCK_CONTENDED_TTL_SECONDS = 5;

export const rescueSshKeys = (deviceId: string): string => `device:${deviceId}:rescue:ssh_pub_keys`;

export const TTL_RESCUE_SSH_KEYS_SECONDS = 24 * 60 * 60;

/** `purpose`/`kind` are lowercased — the zone controller consumer MUST lowercase the same way; value is zone-sealed ciphertext, never plaintext. */
export const deviceSecret = (deviceId: string, purpose: string, kind: string): string =>
  `device:${deviceId}:secrets:${purpose.toLowerCase()}:${kind.toLowerCase()}`;

// No TTL (0 = persist): a BMC credential is durable device state; a fresh seal overwrites the atom under last-newer-wins.
export const TTL_DEVICE_SECRET_SECONDS = 0;

export const vrrpConfig = (prefixId: string): string => `prefix:${prefixId}:config:vrrp`;

// No TTL (0 = persist): no render-on-miss backstop exists (zone controllers discover by SCAN), so the atom must persist; cleared VIPs are removed via explicit DEL.
export const TTL_VRRP_VIP_SECONDS = 0;

// Zone controllers discover the zone's DHCP config set by SCANning `{zoneUuid}:prefix:*:config:dhcp` —
// the key shape is a zone controller wire contract. Value shape: `dhcp-atom.schema.ts`.
export const dhcpConfig = (prefixId: string): string => `prefix:${prefixId}:config:dhcp`;

// No TTL (0 = persist): no render-on-miss backstop exists (zone controllers discover by SCAN), so the atom
// must survive hub outages; a cleared prefix is removed via explicit DEL.
export const TTL_DHCP_CONFIG_SECONDS = 0;

// Zone-global DHCP runtime-tuning atom, point-read by zone controllers as `{zoneUuid}:config:dhcp`.
// Value shape: `dhcp-atom.schema.ts` (DhcpZoneOpsAtomSchema).
export const DHCP_ZONE_CONFIG_KEY = 'config:dhcp';

/** Matches both zone-global (`config:dhcp`) and per-prefix (`prefix:*:config:dhcp`) keys.
 *  Callers that need only zone keys must post-filter with a `/^([^:]+):config:dhcp$/` regex. */
export const DHCP_CONFIG_SCAN_PATTERN = '*:config:dhcp';

// Zone-global DNS config atom key — no zone suffix (ConfigAtomWriter prepends the zone UUID).
export const DNS_CONFIG_KEY = 'config:dns';

// Per-prefix DNS override atom key. The zone controller SCANs `prefix:*:config:dns`.
export const dnsPrefixConfig = (prefixId: string): string => `prefix:${prefixId}:config:dns`;

export const TTL_DNS_CONFIG_SECONDS = 0;

/** Matches both zone-global (`config:dns`) and prefix-override (`prefix:*:config:dns`) keys.
 *  Callers that need only zone keys must post-filter with a `/^([^:]+):config:dns$/` regex. */
export const DNS_CONFIG_SCAN_PATTERN = '*:config:dns';

export const DNS_PREFIX_CONFIG_SCAN_PATTERN = '*:prefix:*:config:dns';

// Zone controllers discover the zone's DNS records by reading `{zoneUuid}:config:dns-records`.
// Value shape: `zctrl/dns/dns-records-atom.schema.ts`.
export const DNS_RECORDS_KEY = 'config:dns-records';

export const TTL_DNS_RECORDS_SECONDS = 0;

export const { dhcpPxeDecision, ipxeChainHit, discoveryPendingFor, deviceHealthSnapshot } = deviceRedisKeys;

// Hub-owned: one manual health check per device per cron interval
export const deviceHealthRequested = (deviceId: string): string => `device:${deviceId}:health-check:requested`;

// Hub-owned hash (field = report jobId): wipe reports that arrived before the device had a Server row.
export const pendingSanitizationReports = (deviceId: string): string =>
  `device:${deviceId}:sanitization-reports:pending`;

// Outlives a stalled commission so the report still lands when qualify creates the Server row on a retry.
export const TTL_PENDING_SANITIZATION_REPORTS_SECONDS = 30 * 24 * 60 * 60;

// Hub-owned: held by one lifecycle request per device from claim through dispatch
export const deviceLifecycleClaim = (deviceId: string): string => `device:${deviceId}:lifecycle:claim`;
