import {
  DeviceRole,
  Prisma,
  ServerLifecycleStatus,
  ServerPowerStatus,
  TagObjectType,
  ZoneNetworkType,
  type PrismaClient,
} from '@repo/database';
import { getErrorMessage } from '@repo/utils';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

/** device:{id}:telemetry, read by the bridge's telegraf publisher; plain JSON, no envelope. */
export const deviceTelemetry = (id: string): string => `device:${id}:telemetry`;

// Roles the bridge's telegraf publisher monitors; infrastructure hardware is polled but never PXE-boots.
// bridges are left out: they do not monitor themselves.
export const MONITORED_DEVICE_ROLES: ReadonlySet<DeviceRole> = new Set([
  DeviceRole.Server,
  DeviceRole.PDU,
  DeviceRole.CDU,
  // all three collapse to the 'network-switch' slug downstream
  DeviceRole.NetworkSwitch,
  DeviceRole.Switch,
  DeviceRole.Router,
]);

const NORTH_SOUTH_TAG = 'north-south';

export const deviceTelemetrySyncSelect = {
  id: true,
  role: true,
  internalName: true,
  zone: { select: { networkType: true } },
  server: { select: { powerStatus: true, lifecycleStatus: true } },
  deviceModel: { select: { slug: true, model: true, manufacturer: { select: { name: true } } } },
  interfaces: {
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      enabled: true,
      mgmtOnly: true,
      ipAddresses: {
        where: { deletedAt: null },
        select: {
          address: true,
          natOutside: { where: { deletedAt: null }, select: { address: true }, orderBy: { address: 'asc' } },
        },
        orderBy: { address: 'asc' },
      },
    },
    orderBy: { name: 'asc' },
  },
} as const satisfies Prisma.DeviceSelect;

export type DeviceTelemetrySyncRow = Prisma.DeviceGetPayload<{ select: typeof deviceTelemetrySyncSelect }>;

const flushSelect = {
  ...deviceTelemetrySyncSelect,
  zoneId: true,
  deletedAt: true,
} as const satisfies Prisma.DeviceSelect;

export type DeviceTelemetryPrisma = Pick<PrismaClient, 'device' | 'interface' | 'ipAddress' | 'tagAssignment'>;

export interface DeviceTelemetryPipeline {
  set(key: string, value: string, nx?: 'NX'): unknown;
  del(key: string): unknown;
  exists(key: string): unknown;
  exec(): Promise<Array<[Error | null, unknown]> | null>;
}

export interface DeviceTelemetryRedis {
  pipeline(): DeviceTelemetryPipeline;
  set(key: string, value: string, ex: 'EX', seconds: number, nx: 'NX'): Promise<string | null>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<number>;
}

export interface DeviceTelemetryLogger {
  log(message: string): void;
  warn(message: string): void;
}

const FLUSH_DELAY_MS = 100;
// how long a failed flush chunk waits before it is queued again
const RETRY_DELAY_MS = 30_000;
export const DEVICE_DATA_SYNC_CHUNK_SIZE = 500;
export const DEVICE_DATA_SWEEP_PAGE_SIZE = 1000;
const BACKFILL_LOCK = 'device-telemetry:backfill';
const BACKFILL_LOCK_TTL_SECONDS = 15 * 60;

/**
 * Owns device:{id}:telemetry. Every path that changes a held value (role, internal name, model, zone,
 * interfaces, their tags, addresses or nat mappings), a server's power or lifecycle state, or a device's deletion calls markDirty
 * after its transaction commits; the batch is rebuilt once, so a burst (discovery, bulk interface edits)
 * costs one query. Startup only fills atoms that are missing.
 */
export class DeviceTelemetrySync {
  private pending = new Set<string>();
  private previousZones = new Map<string, Set<string>>();
  private timer: NodeJS.Timeout | null = null;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly prisma: DeviceTelemetryPrisma,
    // null where the process runs without REDIS_URL: changes are dropped, nothing is published
    private readonly redis: DeviceTelemetryRedis | null,
    private readonly logger: DeviceTelemetryLogger,
  ) {}

  /** `previousZoneId`: the zone the devices left, whose atom must go. */
  markDirty(deviceIds: Iterable<string | null | undefined>, opts: { previousZoneId?: string | null } = {}): void {
    for (const id of deviceIds) {
      if (!id) continue;
      this.pending.add(id);
      if (opts.previousZoneId) {
        const zones = this.previousZones.get(id) ?? new Set<string>();
        zones.add(opts.previousZoneId);
        this.previousZones.set(id, zones);
      }
    }
    if (this.pending.size > 0 && this.timer === null) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.chain = this.chain.then(() => this.flush());
      }, FLUSH_DELAY_MS);
    }
  }

  // these run after the write commits, so a failed read is logged rather than turning the write into an error
  async markInterfacesDirty(interfaceIds: Iterable<string | null | undefined>): Promise<void> {
    const ids = [...new Set([...interfaceIds].filter((id): id is string => !!id))];
    if (ids.length === 0) return;
    try {
      const rows = await this.prisma.interface.findMany({ where: { id: { in: ids } }, select: { deviceId: true } });
      this.markDirty(rows.map((row) => row.deviceId));
    } catch (error) {
      this.logger.warn(`device:{id}:telemetry mark failed for interfaces ${ids.join(',')}: ${getErrorMessage(error)}`);
    }
  }

  // a nat outside address sits on no interface; it reaches the atom through the inside address's device
  async markIpAddressesDirty(ipAddressIds: Iterable<string | null | undefined>): Promise<void> {
    const ids = [...new Set([...ipAddressIds].filter((id): id is string => !!id))];
    if (ids.length === 0) return;
    try {
      const ips = await this.prisma.ipAddress.findMany({
        where: { id: { in: ids } },
        select: {
          interface: { select: { deviceId: true } },
          natInside: { select: { interface: { select: { deviceId: true } } } },
        },
      });
      this.markDirty(ips.flatMap((ip) => [ip.interface?.deviceId, ip.natInside?.interface?.deviceId]));
    } catch (error) {
      this.logger.warn(`device:{id}:telemetry mark failed for addresses ${ids.join(',')}: ${getErrorMessage(error)}`);
    }
  }

  // the atom carries the manufacturer name, so a rename reaches every device of its models
  async markManufacturerDirty(manufacturerId: string): Promise<void> {
    try {
      const rows = await this.prisma.device.findMany({
        where: { deviceModel: { manufacturerId } },
        select: { id: true },
      });
      this.markDirty(rows.map((row) => row.id));
    } catch (error) {
      this.logger.warn(
        `device:{id}:telemetry mark failed for manufacturer ${manufacturerId}: ${getErrorMessage(error)}`,
      );
    }
  }

  /** The devices of a model, read before a model delete nulls their deviceModelId. */
  async devicesOfModel(deviceModelId: string): Promise<string[]> {
    const rows = await this.prisma.device.findMany({ where: { deviceModelId }, select: { id: true } });
    return rows.map((row) => row.id);
  }

  // after the write commits, so a failed read must not turn the committed write into an error
  async markModelDirty(deviceModelId: string): Promise<void> {
    try {
      this.markDirty(await this.devicesOfModel(deviceModelId));
    } catch (error) {
      this.logger.warn(`device:{id}:telemetry mark failed for model ${deviceModelId}: ${getErrorMessage(error)}`);
    }
  }

  /** Runs a model delete and marks its devices, read first because the delete nulls their deviceModelId. */
  async deleteModel<T>(deviceModelId: string, remove: () => Promise<T>): Promise<T> {
    const deviceIds = await this.devicesOfModel(deviceModelId);
    const deleted = await remove();
    this.markDirty(deviceIds);
    return deleted;
  }

  // nest calls this before the global redis and prisma modules close, so marks from the last 100ms still land
  async onModuleDestroy(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
      this.chain = this.chain.then(() => this.flush());
    }
    await this.chain;
  }

  /** Rebuilds every pending atom now; markDirty schedules this on its own. */
  async flush(): Promise<void> {
    const ids = [...this.pending];
    const previousZones = this.previousZones;
    this.pending = new Set();
    this.previousZones = new Map();
    for (let i = 0; i < ids.length; i += DEVICE_DATA_SYNC_CHUNK_SIZE) {
      const chunk = ids.slice(i, i + DEVICE_DATA_SYNC_CHUNK_SIZE);
      try {
        await this.syncChunk(chunk, previousZones);
      } catch (error) {
        this.logger.warn(`device:{id}:telemetry sync failed for ${chunk.join(',')}: ${getErrorMessage(error)}`);
        // nothing else rewrites a live atom, so a failed chunk is queued again after a pause
        setTimeout(() => {
          for (const id of chunk) {
            this.markDirty([id]);
            for (const zoneId of previousZones.get(id) ?? []) this.markDirty([id], { previousZoneId: zoneId });
          }
        }, RETRY_DELAY_MS).unref();
      }
    }
  }

  private async syncChunk(ids: string[], previousZones: Map<string, Set<string>>): Promise<void> {
    if (this.redis === null) return;
    const rows = await this.prisma.device.findMany({ where: { id: { in: ids } }, select: flushSelect });
    const northSouth = await this.northSouthInterfaceIds(rows);
    const pipeline = this.redis.pipeline();
    for (const row of rows) {
      for (const zoneId of previousZones.get(row.id) ?? []) {
        if (zoneId !== row.zoneId) pipeline.del(`${zoneId}:${deviceTelemetry(row.id)}`);
      }
      if (!row.zoneId) continue;
      const key = `${row.zoneId}:${deviceTelemetry(row.id)}`;
      if (isMonitored(row)) {
        pipeline.set(key, JSON.stringify(buildDeviceTelemetryBlob(row, northSouth)));
      } else {
        pipeline.del(key);
      }
    }
    await execOrThrow(pipeline);
  }

  // one instance fills what is missing; a restarting fleet with every atom present loads no device rows
  async backfill(): Promise<void> {
    if (this.redis === null) return;
    const redis = this.redis;
    const token = randomUUID();
    let locked = false;
    // the only caller is fire-and-forget at boot, so nothing here may reject
    try {
      locked = (await redis.set(BACKFILL_LOCK, token, 'EX', BACKFILL_LOCK_TTL_SECONDS, 'NX')) === 'OK';
      if (!locked) return;
      const written = await this.backfillMissing(redis);
      this.logger.log(`device:{id}:telemetry startup backfill: ${written} missing atom(s) written`);
    } catch (error) {
      this.logger.warn(`device:{id}:telemetry startup backfill failed: ${getErrorMessage(error)}`);
    } finally {
      if (locked) {
        try {
          if ((await redis.get(BACKFILL_LOCK)) === token) await redis.del(BACKFILL_LOCK);
        } catch {
          // the lock expires on its own
        }
      }
    }
  }

  private async backfillMissing(redis: DeviceTelemetryRedis): Promise<number> {
    let written = 0;
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.device.findMany({
        where: {
          deletedAt: null,
          zoneId: { not: null },
          OR: [{ role: { in: [...MONITORED_DEVICE_ROLES] } }, { role: null }],
          NOT: { server: { is: { powerStatus: ServerPowerStatus.Off } } },
        },
        select: { id: true, zoneId: true },
        orderBy: { id: 'asc' },
        take: DEVICE_DATA_SWEEP_PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }),
      });
      if (page.length === 0) break;

      const keyed = page.flatMap((row) =>
        row.zoneId ? [{ id: row.id, key: `${row.zoneId}:${deviceTelemetry(row.id)}` }] : [],
      );
      const exists = redis.pipeline();
      for (const { key } of keyed) exists.exists(key);
      const results = await execOrThrow(exists);
      const missing = keyed.filter((_row, i) => results[i]?.[1] !== 1);
      if (missing.length > 0) {
        // the page filter only narrows the scan; isMonitored on the fresh row is the gate, as in a flush
        const rows = (
          await this.prisma.device.findMany({
            where: { id: { in: missing.map((row) => row.id) } },
            select: flushSelect,
          })
        ).filter((row) => row.zoneId !== null && isMonitored(row));
        const northSouth = await this.northSouthInterfaceIds(rows);
        const writes = redis.pipeline();
        // NX: an atom written by a live markDirty since the EXISTS check is newer and wins
        for (const row of rows) {
          writes.set(
            `${row.zoneId}:${deviceTelemetry(row.id)}`,
            JSON.stringify(buildDeviceTelemetryBlob(row, northSouth)),
            'NX',
          );
        }
        await execOrThrow(writes);
        written += rows.length;
      }

      if (page.length < DEVICE_DATA_SWEEP_PAGE_SIZE) break;
      cursor = page[page.length - 1].id;
    }
    return written;
  }

  // interface tags are polymorphic TagAssignment rows, not a relation the device select can follow
  private async northSouthInterfaceIds(rows: DeviceTelemetrySyncRow[]): Promise<Set<string>> {
    const ids = rows
      .filter((row) => row.zone?.networkType === ZoneNetworkType.VPC)
      .flatMap((row) => row.interfaces.map((iface) => iface.id));
    if (ids.length === 0) return new Set();
    const tagged = await this.prisma.tagAssignment.findMany({
      where: { objectType: TagObjectType.INTERFACE, objectId: { in: ids }, tag: { slug: NORTH_SOUTH_TAG } },
      select: { objectId: true },
    });
    return new Set(tagged.map((row) => row.objectId));
  }
}

async function execOrThrow(pipeline: DeviceTelemetryPipeline): Promise<Array<[Error | null, unknown]>> {
  const results = (await pipeline.exec()) ?? [];
  const failed = results.find(([err]) => err !== null);
  if (failed?.[0]) throw failed[0];
  return results;
}

function isMonitored(row: {
  role: DeviceRole | null;
  deletedAt: Date | null;
  server: { powerStatus: ServerPowerStatus | null } | null;
}): boolean {
  return (
    row.deletedAt === null &&
    (row.role === null || MONITORED_DEVICE_ROLES.has(row.role)) &&
    row.server?.powerStatus !== ServerPowerStatus.Off
  );
}

export function deviceRoleSlug(role: DeviceRole | null): string | null {
  switch (role) {
    case DeviceRole.Bridge:
      return 'brokkr-bridge';
    case DeviceRole.NetworkSwitch:
    case DeviceRole.Switch:
    case DeviceRole.Router:
      return 'network-switch';
    case DeviceRole.Server:
      return 'marketplace-hosts';
    case DeviceRole.PDU:
      return 'pdu';
    case DeviceRole.CDU:
      return 'cdu';
    default:
      return null;
  }
}

const hostOf = (address: string): string => address.split('/')[0] ?? address;

function buildDeviceTelemetryBlob(
  device: DeviceTelemetrySyncRow,
  northSouth: ReadonlySet<string>,
): Record<string, unknown> {
  const isVpc = device.zone?.networkType === ZoneNetworkType.VPC;
  // Device.oobIpId is not trusted: the bmc is an interface flagged mgmt-only or named ipmi
  const isBmc = (iface: DeviceTelemetrySyncRow['interfaces'][number]) =>
    iface.mgmtOnly || iface.name.toLowerCase() === 'ipmi';
  const bmcIp = device.interfaces
    .filter(isBmc)
    .flatMap((iface) => iface.ipAddresses.map((ip) => hostOf(ip.address)))
    .find((host) => isIP(host) === 4);
  // a vpc zone serves data on its north-south interfaces, as netplan renders them
  const dataIps = device.interfaces
    .filter((iface) => !isBmc(iface) && (!isVpc || (iface.enabled && northSouth.has(iface.id))))
    .flatMap((iface) => iface.ipAddresses)
    .filter((ip) => isIP(hostOf(ip.address)) === 4);
  const privateIp = isVpc ? dataIps[0] : (dataIps.find((ip) => ip.natOutside.length > 0) ?? dataIps[0]);
  const privateHost = privateIp ? hostOf(privateIp.address) : null;
  const outside = privateIp?.natOutside[0];
  const publicHost = outside ? hostOf(outside.address) : null;
  // an inventory server in a vpc zone holds no customer-facing address
  const publicHidden = isVpc && device.server?.lifecycleStatus === ServerLifecycleStatus.INVENTORY;
  return {
    role: deviceRoleSlug(device.role),
    // the slug collapses switches and routers; telegraf has a profile for switches only
    device_role: device.role,
    bmc_ip: bmcIp ?? null,
    private_ip: privateHost,
    public_ip: publicHidden || publicHost === privateHost ? null : publicHost,
    internal_name: device.internalName,
    device_type: device.deviceModel
      ? {
          slug: device.deviceModel.slug,
          model: device.deviceModel.model,
          manufacturer: { name: device.deviceModel.manufacturer.name },
        }
      : null,
  };
}
