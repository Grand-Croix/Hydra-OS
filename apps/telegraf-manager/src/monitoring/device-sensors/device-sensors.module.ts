import { Module } from '@nestjs/common';

import { BridgeProxyClient, undiciTransport } from '../../bridge/bridge-proxy.client';
import { loadTelegrafManagerConfig } from '../../config/telegraf-manager.config';
import { CachingDeviceVendorHints } from '../common/device-vendor-hints';
import { RedfishDeviceVendorHints } from '../common/redfish-device-vendor-hints';
import {
  ALL_MEASUREMENTS,
  INFO_MEASUREMENTS,
  buildGroupedScrapePlan,
  buildScrapePlan,
  extractPoints,
} from '../common/scrape-plan.service';
import { ProxyChassisStatusReader, ProxyRedfishProbeClient } from '../proxy-adapters';

import { TargetRegistry } from '../telegraf/target-registry';
import { TargetsModule } from '../telegraf/targets.module';
import { buildGroupIntervalSeconds } from '../telegraf/telegraf-config';

import { DeviceSensorsController } from './device-sensors.controller';
import { DeviceSensorsService } from './device-sensors.service';
import type { ScrapePlanDeps } from './device-sensors.types';

function buildDeviceSensorsService(registry: TargetRegistry): DeviceSensorsService {
  const { bridgeApiUrl } = loadTelegrafManagerConfig();
  const proxy = new BridgeProxyClient(undiciTransport(bridgeApiUrl));

  const vendorHints = new CachingDeviceVendorHints(new RedfishDeviceVendorHints(new ProxyRedfishProbeClient(proxy)));
  const scrapePlan: ScrapePlanDeps = {
    buildScrapePlan,
    buildGroupedScrapePlan,
    extractPoints,
    allMeasurements: [...ALL_MEASUREMENTS, ...INFO_MEASUREMENTS],
  };

  // Singleton provider -> its default host-concurrency governor is process-wide, so the per-host
  // caps bound total BMC load across concurrent scrapes. Fresh probe per collect (adapter is stateless).
  return new DeviceSensorsService(vendorHints, () => new ProxyRedfishProbeClient(proxy), scrapePlan, {
    chassisStatus: new ProxyChassisStatusReader(proxy),
    tierOf: (deviceId) => registry.tierOf(deviceId),
    groupIntervalSeconds: buildGroupIntervalSeconds(),
  });
}

@Module({
  imports: [TargetsModule],
  controllers: [DeviceSensorsController],
  providers: [{ provide: DeviceSensorsService, useFactory: buildDeviceSensorsService, inject: [TargetRegistry] }],
})
export class DeviceSensorsModule {}
