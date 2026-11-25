// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface BrokkrEventMap {}

export type BrokkrEventName = keyof BrokkrEventMap & string;

/** The device an event names, read when it fires; never a name, serial, address or anything that points at the machine.
 * @experimental */
export interface EventDevice {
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

export type BrokkrEventHandler<E extends BrokkrEventName> = (payload: BrokkrEventMap[E]) => void | Promise<void>;

export const PLUGIN_EVENT_BUS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_EVENT_BUS');

export const HOST_PLUGIN_ID = 'host';

/** Handler failures are isolated per handler — catch and log inside yours. Unsubscribe (via `on()`'s return) in `onModuleDestroy` to avoid leaks. */
export interface PluginEventBus {
  emit<E extends BrokkrEventName>(event: E, payload: BrokkrEventMap[E]): void;

  on<E extends BrokkrEventName>(event: E, handler: BrokkrEventHandler<E>, opts?: { pluginId?: string }): () => void;

  off<E extends BrokkrEventName>(event: E, handler: BrokkrEventHandler<E>): void;
}
