import { Injectable } from '@nestjs/common';

import type { MonitoringTier, OwnedDevice } from './telegraf-config-renderer.service';

@Injectable()
export class TargetRegistry {
  private readonly devices = new Map<string, OwnedDevice>();
  private primed = false;

  upsert(device: OwnedDevice): void {
    this.devices.set(device.device_id, device);
    this.primed = true;
  }

  remove(deviceId: string): void {
    this.devices.delete(deviceId);
    this.primed = true;
  }

  replaceAll(devices: readonly OwnedDevice[]): void {
    this.devices.clear();
    for (const device of devices) this.devices.set(device.device_id, device);
    this.primed = true;
  }

  // Sorted so the rendered conf is byte-stable regardless of push ordering.
  list(): OwnedDevice[] {
    return [...this.devices.values()].sort((a, b) => a.device_id.localeCompare(b.device_id));
  }

  // False until the first push lands; gates the writer so a restart can't clobber a good conf.
  isPrimed(): boolean {
    return this.primed;
  }

  // Live tier for collect-time enforcement (DeviceSensorsService). Unknown device -> full: a scrape
  // for a device we haven't been told about is not a reason to withhold data.
  tierOf(deviceId: string): MonitoringTier {
    return this.devices.get(deviceId)?.monitoring_tier ?? 'full';
  }
}
