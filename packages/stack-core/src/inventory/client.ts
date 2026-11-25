// Inventory client — fetches real Device records from the brokkr-app API.
//
// The InventoryClient interface is the seam between the engine (which resolves
// topology attributes for rentalId-bound hosts) and the backend that knows the
// physical truth: IP addresses, GPU count/model, CPU count, RAM, etc.
//
// In production (plugin mode or standalone with BROKKR_INVENTORY_URL) this is
// backed by BrokkrInventoryClient, which calls GET /inventory/:id on the
// brokkr-app API. In tests or the sim path it is omitted (undefined) and the
// engine falls back to the synthetic attributes in topology.ts.

import type { TopologyProperty } from '../core/schema.js';

/**
 * Device attributes as returned by the inventory API, mapped onto the engine's
 * TopologyProperty keys. Any property not resolvable from the real device record
 * is left undefined — the engine keeps the existing synthetic value for it.
 */
export type DeviceAttrs = Partial<Record<TopologyProperty, string>>;

/**
 * Minimal inventory client interface. The engine calls `fetchDevice(rentalId)`
 * once per rentalId-bound host at the start of each reconcile wave to refresh
 * topology attributes from the real device record. Implementations must be
 * idempotent and must not throw on 404 (return undefined instead).
 */
export interface InventoryClient {
  /**
   * Fetch topology attributes for a device by its id (the rentalId as used in
   * the stack spec). Returns undefined when the device is not found or
   * when the fetch fails (non-fatal — the engine retains its last-known attrs).
   */
  fetchDevice(rentalId: string): Promise<DeviceAttrs | undefined>;
}

// ── Wire shape from brokkr-app GET /inventory/:id ────────────────────────────
// Typed narrowly — only the fields the engine maps to TopologyProperty.
//
// Field-unit notes (verified against InventoryListingSchema + hardware-summary.projection.ts):
//   specs.memory.total  — totalSizeMb from MemoryConfig: value is in **megabytes** (MB),
//                         despite the Zod schema description saying "bytes". Divide by 1024
//                         to obtain GiB, not by 1024^3.
//   specs.cpu.totalThreads — total hardware threads across all sockets (sum of Cpu.threadCount).
//   networking.ipv4     — primary data-plane IPv4 address (no CIDR suffix).

interface InventorySpecs {
  cpu?: { totalThreads?: number | null; count?: number | null } | null;
  gpu?: { model?: string | null; count?: number | null } | null;
  // total is in MB (MemoryConfig.totalSizeMb), NOT bytes.
  memory?: { total?: number | null } | null;
}

interface InventoryNetworking {
  ipv4?: string | null;
}

interface InventoryDevice {
  id: string;
  name: string;
  specs?: InventorySpecs | null;
  networking?: InventoryNetworking | null;
}

// specs.memory.total is MemoryConfig.totalSizeMb — megabytes, not bytes.
// Dividing by 1024 converts MB → GiB (matching the synthetic topology.ts values).
const MB_PER_GIB = 1024;

/** Map an InventoryDevice record onto the engine's TopologyProperty attrs. */
export function deviceToAttrs(device: InventoryDevice): DeviceAttrs {
  const gpu = device.specs?.gpu;
  const cpu = device.specs?.cpu;
  const mem = device.specs?.memory;
  const net = device.networking;

  const gpuCount = gpu?.count ?? 0;
  const gpuModel = gpu?.model ?? '';
  const isGpu = gpuCount > 0;

  const attrs: DeviceAttrs = {
    name: device.name,
    gpuCount: String(gpuCount),
    gpuModel: gpuModel,
    rdma: isGpu ? 'true' : 'false',
  };

  // CPU threads → cpuCount (total hardware threads, consistent with synthetic).
  const threads = cpu?.totalThreads ?? cpu?.count ?? undefined;
  if (threads !== undefined && threads !== null) {
    attrs.cpuCount = String(threads);
  }

  // Memory: API returns MB (MemoryConfig.totalSizeMb); convert to GiB.
  const memMb = mem?.total ?? undefined;
  if (memMb !== undefined && memMb !== null) {
    attrs.memoryGiB = String(Math.round(memMb / MB_PER_GIB));
  }

  // Primary IPv4 address.
  const ipv4 = net?.ipv4 ?? undefined;
  if (ipv4) {
    attrs.ip = ipv4;
    attrs.networkIp = ipv4;
  }

  return attrs;
}

/**
 * HTTP inventory client backed by the brokkr-app REST API.
 *
 * Constructor accepts the API base URL (e.g. "https://app.example.com") and an
 * optional bearer token for authenticated endpoints. The URL is trimmed of any
 * trailing slash; the path `/inventory/:id` is appended on each call.
 *
 * Errors (network, non-2xx responses, JSON parse) are caught and logged to
 * stderr — the calling `refreshHostAttrs` step treats undefined as non-fatal.
 */
export class BrokkrInventoryClient implements InventoryClient {
  private readonly base: string;
  private readonly authHeader: string | undefined;

  constructor(baseUrl: string, opts?: { token?: string }) {
    this.base = baseUrl.replace(/\/+$/, '');
    this.authHeader = opts?.token ? `Bearer ${opts.token}` : undefined;
  }

  async fetchDevice(rentalId: string): Promise<DeviceAttrs | undefined> {
    const url = `${this.base}/inventory/${encodeURIComponent(rentalId)}`;
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (this.authHeader) headers['Authorization'] = this.authHeader;
      const res = await fetch(url, { headers });
      if (res.status === 404) return undefined;
      if (!res.ok) {
        process.stderr.write(`[stack:inventory] GET ${url} → ${res.status} ${res.statusText}\n`);
        return undefined;
      }
      const body = (await res.json()) as InventoryDevice;
      return deviceToAttrs(body);
    } catch (err) {
      process.stderr.write(`[stack:inventory] fetch ${url} failed: ${String(err)}\n`);
      return undefined;
    }
  }
}

/**
 * A device as surfaced by the fleet inventory, used for mesh seeding and
 * allocation. `zone` is an opaque zone/data-center tag. (Relocated here from
 * the deleted zone-controller-Redis client — the shape is inventory-source-agnostic.)
 */
export interface FleetDevice {
  id: string;
  name?: string;
  ip?: string;
  status?: string;
  role?: string;
  deviceType?: string;
  buildarch?: string;
  isPlaceholder?: boolean;
  zone?: string;
}
