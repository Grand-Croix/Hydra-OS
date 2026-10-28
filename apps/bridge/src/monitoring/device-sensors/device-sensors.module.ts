import { Module, Scope } from '@nestjs/common';

import { HostConcurrencyGovernor } from '@repo/monitoring-common';
import type { BmcCredentials } from '../../common/bmc.types';
import { RedisService } from '../../common/redis/redis.service';
import { logWarning } from '../../core/logging/bridge-logger';
import { getCipherForDevice } from '../../oob/ipmi/cipher';
import { createIpmiDevice, withCipher } from '../../oob/ipmi/device';
import { executeMetricsCommand } from '../../oob/ipmi/handlers/metrics';
import { RedfishBaseHandler, RedfishDevice } from '../../redfish/index.js';

import { CachingDeviceVendorHints } from '../common/device-vendor-hints';
import { RedfishDeviceVendorHints } from '../common/redfish-device-vendor-hints';
import {
  ALL_MEASUREMENTS,
  INFO_MEASUREMENTS,
  buildGroupedScrapePlan as buildGroupedScrapePlanFn,
  buildScrapePlan as buildScrapePlanFn,
  extractPoints as extractPointsFn,
  type MeasurementPoints as ScrapePlanMeasurementPoints,
  type SensorProbe as ScrapePlanSensorProbe,
  type VendorHints as ScrapePlanVendorHints,
} from '../common/scrape-plan.service';
import { buildHostConcurrencyConfig } from '../monitoring.config';

import { DeviceSensorsController } from './device-sensors.controller';
import { DeviceSensorsService } from './device-sensors.service';
import type {
  ChassisStatusReader,
  DeviceVendorHints,
  MeasurementPoints,
  RedfishProbeClient,
  ScrapeGroup,
  ScrapePlanDeps,
  SensorProbe,
  VendorHints,
} from './device-sensors.types';
import { RedisMonitoringPlanCache } from './monitoring-plan-cache';

const APP_CLASS_NAME = 'redfish-handler-probe-client';
const CHASSIS_STATUS_COMMAND = ['chassis', 'status'];
const AUTH_REJECTED_STATUSES = new Set([401, 403]);

class RedfishHandlerProbeClient implements RedfishProbeClient {
  authRejected = false;

  resetAuth(): void {
    this.authRejected = false;
  }

  async get(
    bmcIp: string,
    path: string,
    opts: { username: string; password: string; jobId?: string; signal?: AbortSignal },
  ): Promise<Record<string, unknown> | null> {
    const jobId = opts.jobId ?? '';
    const device = new RedfishDevice(jobId, '', bmcIp, opts.username, opts.password);
    const handler = new RedfishBaseHandler(device, jobId);

    let body: Record<string, unknown>;
    try {
      body = await handler.fetch('GET', path, {});
    } catch (error) {
      logWarning(`redfish probe error: ${path}: ${error instanceof Error ? error.message : String(error)}`, {
        appClassName: APP_CLASS_NAME,
        jobId,
      });
      return null;
    }

    const last = device.callStack[device.callStack.length - 1];
    if (last !== undefined && last.status !== null && AUTH_REJECTED_STATUSES.has(last.status)) {
      this.authRejected = true;
    }
    device.callStack.pop();

    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return null;
    }
    if (Object.keys(body).length === 0) {
      return null;
    }
    if ('error' in body || 'xml' in body || 'unknown' in body) {
      return null;
    }
    return body;
  }
}

let vendorHintsSingleton: CachingDeviceVendorHints | null = null;
function getDeviceVendorHints(probe: RedfishProbeClient): CachingDeviceVendorHints {
  if (vendorHintsSingleton === null) {
    vendorHintsSingleton = new CachingDeviceVendorHints(
      new RedfishDeviceVendorHints(probe as unknown as ConstructorParameters<typeof RedfishDeviceVendorHints>[0]),
    );
  }
  return vendorHintsSingleton;
}

// Process-wide: the per-host caps only bound BMC load if every in-flight scrape of a host shares
// one governor, and the enclosing provider is REQUEST-scoped.
let governorSingleton: HostConcurrencyGovernor | null = null;
function getHostConcurrencyGovernor(): HostConcurrencyGovernor {
  if (governorSingleton === null) {
    governorSingleton = new HostConcurrencyGovernor(buildHostConcurrencyConfig());
  }
  return governorSingleton;
}

function buildScrapePlanDeps(): ScrapePlanDeps {
  return {
    buildScrapePlan(hints: VendorHints): SensorProbe[] {
      const plan = buildScrapePlanFn(hints as unknown as ScrapePlanVendorHints);
      return plan as unknown as SensorProbe[];
    },
    buildGroupedScrapePlan(hints: VendorHints): Record<ScrapeGroup, SensorProbe[]> {
      const grouped = buildGroupedScrapePlanFn(hints as unknown as ScrapePlanVendorHints);
      return grouped as unknown as Record<ScrapeGroup, SensorProbe[]>;
    },
    extractPoints(body, probe): MeasurementPoints {
      const result: ScrapePlanMeasurementPoints = extractPointsFn(body, probe as unknown as ScrapePlanSensorProbe);
      return result as unknown as MeasurementPoints;
    },
    allMeasurements: [...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS],
  };
}

// oob/ipmi primitives, not MonitoringIpmiService: that only comes with MonitoringIpmiModule, whose
// controller needs app-root globals, leaving this module unbootable. A failed command yields null.
function buildChassisStatusReader(redis: RedisService): ChassisStatusReader {
  return {
    async read(deviceId: string, creds: BmcCredentials): Promise<string | null> {
      const device = createIpmiDevice({
        ip: creds.bmcIp,
        username: creds.username,
        password: creds.password,
        jobId: deviceId,
      });
      const cipher = await getCipherForDevice(redis.connection, device, deviceId);
      const result = await executeMetricsCommand(withCipher(device, cipher), CHASSIS_STATUS_COMMAND);
      return result.ok ? result.stdout : null;
    },
  };
}

function buildDeviceSensorsService(redis: RedisService): DeviceSensorsService {
  const hintsProbe = new RedfishHandlerProbeClient();
  const vendorHints = getDeviceVendorHints(hintsProbe) as unknown as DeviceVendorHints;
  // Persist the detected hints in a zone-shared Redis atom so a restart/rebalance skips re-detection.
  const planCachedHints = new RedisMonitoringPlanCache(redis, vendorHints);
  const scrapePlan = buildScrapePlanDeps();
  // Fresh probe per collect() so authRejected state doesn't leak across concurrent calls.
  return new DeviceSensorsService(planCachedHints, () => new RedfishHandlerProbeClient(), scrapePlan, {
    chassisStatus: buildChassisStatusReader(redis),
    governor: getHostConcurrencyGovernor(),
  });
}

@Module({
  controllers: [DeviceSensorsController],
  providers: [
    {
      provide: DeviceSensorsService,
      // RedisModule is @Global, so no import is needed for RedisService.
      inject: [RedisService],
      useFactory: buildDeviceSensorsService,
      scope: Scope.REQUEST,
    },
  ],
  exports: [DeviceSensorsService],
})
export class DeviceSensorsModule {}
