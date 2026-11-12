import type { DeviceMonitoringState, DeviceSnmpCredentials } from '@repo/monitoring-common';
import type { BmcCredentials } from '../../common/bmc.types';

export interface BridgePartitionerPort {
  owns(deviceId: string): boolean;
}

export interface BmcCredentialsLookupPort {
  get(deviceId: string): Promise<BmcCredentials | null>;
}

export interface DiscoveryTiming {
  activeDeviceRescanMs: number;
  unresolvedRetryMs: number;
  // null when the zone switched snmp collection off, which stops the probe too
  snmpProbeMs: number | null;
  stateRefreshMs: number;
  stateTtlMs: number;
  halfOpenCooldownMs: number;
  targetRefreshMs: number;
}

export interface ActiveDevicesPort {
  iterActiveDeviceIds(jobId: string, rescanMs: number): AsyncIterable<string>;
  getCachedDeviceTelemetry(deviceId: string, jobId: string): Promise<Record<string, unknown> | null>;
}

export interface InfraTargetsPort {
  extractRole(deviceData: Record<string, unknown> | null): string | null;
  classifyRole(role: string | null): string;
}

export interface PduVendorClassifierPort {
  classifyPduVendor(deviceData: Record<string, unknown> | null): string | null;
}

// True = the device is demoted to ICMP-only (persistent sensor-scrape failure); its Redfish/IPMI
// sensor stanzas are dropped from the rendered config so a bad-cred BMC is not hammered.
export interface SensorDemotionPort {
  isDemoted(deviceId: string): Promise<boolean>;
}

// the hub's zone telegraf settings atom value, forwarded to telegraf-manager unparsed; null = not published
export interface ZoneTelegrafConfigPort {
  read(jobId: string): Promise<unknown>;
}

// null means the device has no snmp secret; a failed read throws, so it is retried rather than cached as none
export interface SnmpCredentialsLookupPort {
  get(deviceId: string): Promise<DeviceSnmpCredentials | null>;
}

// where the bridge leaves each tracked device's collection tier for the hub's zone telemetry page
export interface DeviceMonitoringStatePort {
  write(deviceId: string, state: DeviceMonitoringState, ttlSeconds: number, jobId: string): Promise<void>;
}

// hub announcements of a zone telegraf settings change; each bridge listens, so all of them hear it
export interface ZoneTelegrafConfigEventsPort {
  start(onChange: () => void): void;
  close(): Promise<void>;
}

export interface TelegrafConfigWriterLogger {
  info(message: string, context?: { jobId?: string; appClassName?: string }): Promise<void>;
  warning(message: string, context?: { jobId?: string; appClassName?: string }): Promise<void>;
}
