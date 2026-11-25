import {
  ZONE_TELEMETRY_DEVICE_ROLES,
  ZoneTelemetryDeviceRoleSchema,
  ZoneTelemetryDevicesQuerySchema,
  type ZoneTelemetryDevice,
  type ZoneTelemetryDeviceRole,
  type ZoneTelemetryDeviceState,
} from '@repo/api-client';
import { DeviceRole, Prisma, ServerPowerStatus, type PrismaClient } from '@repo/database';
import { deviceMonitoringStateKey, deviceMonitoringStateSchema, type MonitoringTier } from '@repo/monitoring-common';
import type { z } from 'zod';

export type ZoneTelemetryDevicesPrisma = Pick<PrismaClient, 'device'>;
export interface ZoneTelemetryStateReader {
  mget(keys: string[]): Promise<(string | null)[]>;
}

export interface ZoneTelemetryDevicesResult {
  devices: ZoneTelemetryDevice[];
  truncated: boolean;
  counts: { role: ZoneTelemetryDeviceRole; state: ZoneTelemetryDeviceState; count: number }[];
}

// legacy roles that are still monitored, listed under the role each folds into
const LEGACY_ROLE_FOLD = new Map<DeviceRole, ZoneTelemetryDeviceRole>([[DeviceRole.NetworkSwitch, DeviceRole.Switch]]);
const MONITORED_ROLES: DeviceRole[] = [...ZONE_TELEMETRY_DEVICE_ROLES, ...LEGACY_ROLE_FOLD.keys()];

const DEVICE_SELECT = {
  id: true,
  name: true,
  internalName: true,
  role: true,
  monitoringPaused: true,
  server: { select: { powerStatus: true } },
} as const satisfies Prisma.DeviceSelect;

const DEVICE_LIST_LIMIT = 100;

const TIER_STATES: Record<MonitoringTier, ZoneTelemetryDeviceState> = {
  full: 'ok',
  degraded: 'degraded',
  unauthorized: 'credentials_rejected',
  suspended: 'unreachable',
};

type DeviceRow = Prisma.DeviceGetPayload<{ select: typeof DEVICE_SELECT }>;

// the one device-state listing behind the hub and admin telemetry tabs; callers check access and the zone
export async function listZoneTelemetryDevices(
  prisma: ZoneTelemetryDevicesPrisma,
  states: ZoneTelemetryStateReader,
  zoneId: string,
  query: z.infer<typeof ZoneTelemetryDevicesQuerySchema>,
): Promise<ZoneTelemetryDevicesResult> {
  const search = query.search?.trim();
  const rows = await prisma.device.findMany({
    where: {
      zoneId,
      deletedAt: null,
      role: { in: MONITORED_ROLES },
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { internalName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: DEVICE_SELECT,
    orderBy: { name: 'asc' },
  });
  // grouped by the role reported after the fold, so legacy switches sit with the rest
  const devices = (await withStates(states, zoneId, rows)).sort(
    (a, b) => ZONE_TELEMETRY_DEVICE_ROLES.indexOf(a.role) - ZONE_TELEMETRY_DEVICE_ROLES.indexOf(b.role),
  );

  const tally = new Map<string, { role: ZoneTelemetryDeviceRole; state: ZoneTelemetryDeviceState; count: number }>();
  for (const { role, state } of devices) {
    const entry = tally.get(`${role}:${state}`) ?? { role, state, count: 0 };
    entry.count += 1;
    tally.set(`${role}:${state}`, entry);
  }
  const matching = devices.filter(
    (device) =>
      (query.role === undefined || device.role === query.role) &&
      (query.state === undefined || device.state === query.state),
  );

  return {
    devices: matching.slice(0, DEVICE_LIST_LIMIT),
    truncated: matching.length > DEVICE_LIST_LIMIT,
    counts: [...tally.values()],
  };
}

/** Null when the device is not a monitored device of this zone; the caller republishes the zone config. */
export async function setZoneTelemetryDevicePaused(
  prisma: ZoneTelemetryDevicesPrisma,
  states: ZoneTelemetryStateReader,
  zoneId: string,
  deviceId: string,
  monitoringPaused: boolean,
): Promise<ZoneTelemetryDevice | null> {
  const where = {
    id: deviceId,
    zoneId,
    deletedAt: null,
    role: { in: MONITORED_ROLES },
  } satisfies Prisma.DeviceWhereInput;
  const { count } = await prisma.device.updateMany({ where, data: { monitoringPaused } });
  // the re-read keeps the write's scope so a device moved or deleted in between reads as missing
  const row = count === 0 ? null : await prisma.device.findFirst({ where, select: DEVICE_SELECT });
  if (!row) return null;
  const [device] = await withStates(states, zoneId, [row]);
  return device ?? null;
}

// the owning zone controller relays each collected device's tier: redfish outcomes for servers and cdus, its snmp probe for pdus and switches
async function withStates(
  states: ZoneTelemetryStateReader,
  zoneId: string,
  rows: DeviceRow[],
): Promise<ZoneTelemetryDevice[]> {
  const raws =
    rows.length === 0 ? [] : await states.mget(rows.map((row) => `${zoneId}:${deviceMonitoringStateKey(row.id)}`));
  return rows.map((row, i) => {
    const base = {
      id: row.id,
      name: row.name,
      internalName: row.internalName,
      role: ZoneTelemetryDeviceRoleSchema.parse(LEGACY_ROLE_FOLD.get(row.role) ?? row.role),
      monitoringPaused: row.monitoringPaused,
    };
    if (row.monitoringPaused) return { ...base, state: 'paused', stateSince: null };
    // the hub stops publishing a powered-off server, so no zone controller reports one
    if (row.server?.powerStatus === ServerPowerStatus.Off) return { ...base, state: 'powered_off', stateSince: null };
    const raw = raws[i];
    const parsed = raw == null ? null : deviceMonitoringStateSchema.safeParse(JSON.parse(raw));
    if (parsed?.success) {
      return { ...base, state: TIER_STATES[parsed.data.tier], stateSince: new Date(parsed.data.since).toISOString() };
    }
    return { ...base, state: 'no_data', stateSince: null };
  });
}
