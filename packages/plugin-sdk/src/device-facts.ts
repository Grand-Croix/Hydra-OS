/** Bound by the hub. Lets a plugin with no database access read the device an event names.
 * @experimental */
export const PLUGIN_DEVICE_FACTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_DEVICE_FACTS');

/** A device's state, placement, hardware and listed prices; never a name, serial or address.
 * @experimental */
export interface DeviceFacts {
  serverId: string | null;
  role: string | null;
  serverRole: string | null;
  status: string;
  lifecycleStatus: string | null;
  powerStatus: string | null;
  zoneId: string | null;
  supplierOrganizationId: string | null;
  vendor: string | null;
  model: string | null;
  architecture: string | null;
  cpuVendor: string | null;
  /** The first CPU socket. */
  cpuModel: string | null;
  cpuCount: number;
  cpuCores: number | null;
  gpuVendor: string | null;
  /** The first GPU. */
  gpuModel: string | null;
  gpuArchitecture: string | null;
  gpuCount: number;
  gpuMemoryMb: number | null;
  memoryMb: number | null;
  storageDriveCount: number;
  storageBytes: number;
  teeCapable: string | null;
  teeEnabled: boolean | null;
  vpcCapable: boolean | null;
  ecoMode: boolean | null;
  isListed: boolean | null;
  isInterruptible: boolean | null;
  hourlyPrice: number | null;
  floorHourlyPrice: number | null;
  /** When the device was added to the hub, ISO 8601. */
  createdAt: string;
}

/** @experimental */
export interface PluginDeviceFacts {
  /** Null when the device does not exist. Throws when the read fails. */
  read(deviceId: string): Promise<DeviceFacts | null>;
}
