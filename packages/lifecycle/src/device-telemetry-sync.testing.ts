import { type Mocked, vi } from 'vitest';
import { DeviceTelemetrySync } from './device-telemetry-sync';

// typed as Mocked so a public method added to DeviceTelemetrySync fails to compile until it is stubbed here
export function createDeviceTelemetrySyncMock(): Mocked<DeviceTelemetrySync> {
  const sync: DeviceTelemetrySync = Object.create(DeviceTelemetrySync.prototype);
  return Object.assign(sync, {
    markDirty: vi.fn<DeviceTelemetrySync['markDirty']>(),
    markInterfacesDirty: vi.fn<DeviceTelemetrySync['markInterfacesDirty']>(),
    markIpAddressesDirty: vi.fn<DeviceTelemetrySync['markIpAddressesDirty']>(),
    markManufacturerDirty: vi.fn<DeviceTelemetrySync['markManufacturerDirty']>(),
    devicesOfModel: vi.fn<DeviceTelemetrySync['devicesOfModel']>(),
    markModelDirty: vi.fn<DeviceTelemetrySync['markModelDirty']>(),
    deleteModel: vi.fn<DeviceTelemetrySync['deleteModel']>((_id, remove) => remove()),
    onModuleDestroy: vi.fn<DeviceTelemetrySync['onModuleDestroy']>(),
    flush: vi.fn<DeviceTelemetrySync['flush']>(),
    backfill: vi.fn<DeviceTelemetrySync['backfill']>(),
    reconcile: vi.fn<DeviceTelemetrySync['reconcile']>(),
  });
}
