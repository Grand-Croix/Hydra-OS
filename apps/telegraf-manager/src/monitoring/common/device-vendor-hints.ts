export enum GpuLayout {
  NONE = 'none',
  DELL_IDRAC9 = 'dell_idrac9',
  LENOVO_XCC = 'lenovo_xcc',
  CISCO_CBMC = 'cisco_cbmc',
  GRAPHICS_CONTROLLER = 'graphics_controller',
  SUPERMICRO_ASPEED = 'supermicro_aspeed',
  NVIDIA_HGX = 'nvidia_hgx',
}

export interface VendorHints {
  // lowercased ServiceRoot vendor (identifyVendor); '' when unknown, which keeps every ipmi gap-filler running
  readonly vendor: string;
  // host ComputerSystem, the PowerState and product identity source
  readonly systemPath: string;
  readonly baselineChassisId: string;
  readonly baselineUrlTrailingSlash: boolean;
  readonly gpuLayout: GpuLayout;
  readonly gpuCount: number;
  readonly gpuSlots: readonly number[];
  readonly gpuChassisIds: readonly string[];
  /** NVSwitch chassis ids (HGX fabric chips); each exposes a single temperature sensor. Empty off HGX. */
  readonly nvswitchChassisIds: readonly string[];
  /** ProcessorMetrics member paths (utilization/activity), independent of gpuLayout. Empty on most models. */
  readonly gpuProcessorPaths: readonly string[];
  // Per-GPU thermal sensor paths aligned by GPU index (element i is GPU i+1), '' where none. Only
  // Lenovo XCC fills it: its GPU thermal is the opaque-id PCIe-slot sensor resolved at discovery.
  readonly gpuTempSensorPaths: readonly string[];
  readonly cpuProcessorPaths: readonly string[];
  readonly drivePaths: readonly string[];
  readonly nicPaths: readonly string[];
}

export function defaultVendorHints(): VendorHints {
  return Object.freeze({
    vendor: '',
    systemPath: '/redfish/v1/Systems/1',
    baselineChassisId: '1',
    baselineUrlTrailingSlash: false,
    gpuLayout: GpuLayout.NONE,
    gpuCount: 0,
    gpuSlots: Object.freeze([]) as readonly number[],
    gpuChassisIds: Object.freeze([]) as readonly string[],
    nvswitchChassisIds: Object.freeze([]) as readonly string[],
    gpuProcessorPaths: Object.freeze([]) as readonly string[],
    gpuTempSensorPaths: Object.freeze([]) as readonly string[],
    cpuProcessorPaths: Object.freeze([]) as readonly string[],
    drivePaths: Object.freeze([]) as readonly string[],
    nicPaths: Object.freeze([]) as readonly string[],
  });
}

export interface DeviceVendorHints {
  get(deviceId: string): Promise<VendorHints>;
}

export class EmptyDeviceVendorHints implements DeviceVendorHints {
  async get(_deviceId: string): Promise<VendorHints> {
    return defaultVendorHints();
  }
}

const DEFAULT_TTL_SECONDS = 24 * 3600;
const DEFAULT_NEGATIVE_TTL_SECONDS = 60;

// hints any reachable bmc fills; the other countable hints only appear alongside one of these
export const DISCOVERY_EVIDENCE = [
  'gpuCount',
  'gpuChassisIds',
  'gpuSlots',
  'drivePaths',
  'nicPaths',
  'cpuProcessorPaths',
] as const satisfies ReadonlyArray<keyof VendorHints>;

// A blank discovery means the BMC was unreachable/unauthorized at probe time, not that the box has
// none, so it gets a short TTL and re-discovers once the BMC recovers.
function discoveredNothing(hints: VendorHints): boolean {
  return DISCOVERY_EVIDENCE.every((field) => {
    const value = hints[field];
    return typeof value === 'number' ? value === 0 : value.length === 0;
  });
}

export class CachingDeviceVendorHints implements DeviceVendorHints {
  private readonly inner: DeviceVendorHints;
  private readonly ttlSeconds: number;
  private readonly negativeTtlSeconds: number;
  private readonly clock: () => number;
  private readonly cache = new Map<string, { ts: number; hints: VendorHints }>();
  // telegraf fires every scrape group at once on start; share one discovery per device
  private readonly inFlight = new Map<string, Promise<VendorHints>>();

  constructor(
    inner: DeviceVendorHints,
    ttlSeconds: number = DEFAULT_TTL_SECONDS,
    negativeTtlSeconds: number = DEFAULT_NEGATIVE_TTL_SECONDS,
    clock: () => number = monotonicSeconds,
  ) {
    this.inner = inner;
    this.ttlSeconds = ttlSeconds;
    this.negativeTtlSeconds = negativeTtlSeconds;
    this.clock = clock;
  }

  async get(deviceId: string): Promise<VendorHints> {
    const now = this.clock();
    const entry = this.cache.get(deviceId);
    if (entry !== undefined) {
      const ttl = discoveredNothing(entry.hints) ? this.negativeTtlSeconds : this.ttlSeconds;
      if (now - entry.ts < ttl) {
        return entry.hints;
      }
    }
    const pending = this.inFlight.get(deviceId);
    if (pending !== undefined) return pending;
    const discovery = this.inner
      .get(deviceId)
      .then((hints) => {
        this.cache.set(deviceId, { ts: now, hints });
        return hints;
      })
      .finally(() => this.inFlight.delete(deviceId));
    this.inFlight.set(deviceId, discovery);
    return discovery;
  }

  invalidate(deviceId?: string | null): void {
    if (deviceId === undefined || deviceId === null) {
      this.cache.clear();
      return;
    }
    this.cache.delete(deviceId);
  }
}

function monotonicSeconds(): number {
  return performance.now() / 1000;
}
