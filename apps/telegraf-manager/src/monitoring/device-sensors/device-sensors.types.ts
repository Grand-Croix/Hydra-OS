import type { VendorHints } from '../common/device-vendor-hints';
import type { MeasurementPoints, ScrapeGroup, SensorProbe } from '../common/scrape-plan.service';
import { SCRAPE_GROUPS } from '../common/scrape-plan.service';

export { GpuLayout } from '../common/device-vendor-hints';
export type { DeviceVendorHints, VendorHints } from '../common/device-vendor-hints';
export type { RedfishProbeClient } from '../common/redfish-device-vendor-hints';
export { SCRAPE_GROUPS } from '../common/scrape-plan.service';
export type { Extract, MeasurementPoints, ScrapeGroup, SensorPoint, SensorProbe } from '../common/scrape-plan.service';

/** Returns raw ipmitool stdout for `command` (csv form when asked), or null when the call fails. */
export interface IpmiReader {
  read(deviceId: string, command: readonly string[], csv: boolean): Promise<string | null>;
}

// Live telemetry / drive-NIC health / near-static inventory, plus the IPMI chassis-status
// flags and the `all`-in-one default. Each maps to its own focused scrape at its own interval.
export const MONITORING_GROUPS = ['all', ...SCRAPE_GROUPS, 'chassis_status'] as const;
export type MonitoringGroup = (typeof MONITORING_GROUPS)[number];

export interface ScrapePlanDeps {
  buildScrapePlan(hints: VendorHints): SensorProbe[];
  buildGroupedScrapePlan(hints: VendorHints): Record<ScrapeGroup, SensorProbe[]>;
  extractPoints(body: Record<string, unknown>, probe: SensorProbe): MeasurementPoints;
  readonly allMeasurements: ReadonlyArray<string>;
}
