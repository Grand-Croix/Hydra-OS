import type { BmcCredentials } from '../../common/bmc.types';
import type { SensorProbe } from '../common/cdu-scrape-plan.service';
import type { VendorHints } from '../common/device-vendor-hints';
import { SCRAPE_GROUPS, type ScrapeGroup } from '../common/scrape-plan.service';

export type { Extract, SensorProbe } from '../common/cdu-scrape-plan.service';
export { GpuLayout } from '../common/device-vendor-hints';
export type { VendorHints } from '../common/device-vendor-hints';

export type SensorPoint = Record<string, string | number>;

export type MeasurementPoints = Record<string, SensorPoint[]>;

export interface DeviceVendorHints {
  get(deviceId: string, creds: BmcCredentials): Promise<VendorHints>;
}

export interface RedfishProbeClient {
  authRejected: boolean;
  resetAuth(): void;
  get(
    bmcIp: string,
    path: string,
    opts: { username: string; password: string; jobId?: string; signal?: AbortSignal },
  ): Promise<Record<string, unknown> | null>;
}

/** Returns raw `ipmitool chassis status` stdout, or null when the call fails. */
export interface ChassisStatusReader {
  read(deviceId: string, creds: BmcCredentials): Promise<string | null>;
}

// Live telemetry / drive-NIC health / near-static inventory, plus the IPMI chassis-status
// flags and the `all`-in-one default. Each maps to its own focused scrape at its own interval.
export type { ScrapeGroup };
// Single source of truth for the group set: derives both MonitoringGroup and the request schema's
// z.enum, so a new ScrapeGroup member propagates to the API instead of 400-ing silently.
export const MONITORING_GROUPS = ['all', ...SCRAPE_GROUPS, 'chassis_status'] as const;
export type MonitoringGroup = (typeof MONITORING_GROUPS)[number];

export interface ScrapePlanDeps {
  buildScrapePlan(hints: VendorHints): SensorProbe[];
  buildGroupedScrapePlan(hints: VendorHints): Record<ScrapeGroup, SensorProbe[]>;
  extractPoints(body: Record<string, unknown>, probe: SensorProbe): MeasurementPoints;
  readonly allMeasurements: ReadonlyArray<string>;
}
