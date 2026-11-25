import type { EventDevice } from '@hydrahost/plugin-sdk';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { Prisma, PrismaClient } from '@repo/database';

const EVENT_DEVICE_SELECT = {
  role: true,
  status: true,
  zoneId: true,
  supplierId: true,
  architecture: true,
  createdAt: true,
  deviceModel: { select: { model: true, manufacturer: { select: { name: true } } } },
  server: {
    select: {
      id: true,
      serverRole: true,
      lifecycleStatus: true,
      powerStatus: true,
      teeCapable: true,
      teeEnabled: true,
      vpcCapable: true,
      ecoMode: true,
      isListed: true,
      isInterruptible: true,
      hourlyPrice: true,
      floorHourlyPrice: true,
    },
  },
  cpus: { select: { vendor: true, model: true, coreCount: true }, orderBy: { socketIndex: 'asc' } },
  gpus: { select: { vendor: true, model: true, architecture: true, memoryTotalMb: true }, orderBy: { index: 'asc' } },
  memoryConfig: { select: { totalSizeMb: true } },
  storageDrives: { select: { sizeBytes: true } },
} satisfies Prisma.DeviceSelect;

/** The device an event names. Null when there is none, or when the read fails: an event never fails its emitter. */
export async function readEventDevice(
  deviceId: string | null,
  client?: Pick<PrismaClient, 'device'>,
): Promise<EventDevice | null> {
  if (!deviceId) return null;
  try {
    const row = await (client ?? ActiveRecordRegistry.client).device.findUnique({
      where: { id: deviceId },
      select: EVENT_DEVICE_SELECT,
    });
    if (!row) return null;
    const server = row.server;
    const cpu = row.cpus[0];
    const gpu = row.gpus[0];
    const cores = row.cpus.flatMap((c) => (c.coreCount === null ? [] : [c.coreCount]));
    return {
      serverId: server?.id ?? null,
      role: row.role,
      serverRole: server?.serverRole ?? null,
      status: row.status,
      lifecycleStatus: server?.lifecycleStatus ?? null,
      powerStatus: server?.powerStatus ?? null,
      zoneId: row.zoneId,
      supplierOrganizationId: row.supplierId,
      vendor: row.deviceModel?.manufacturer.name ?? null,
      model: row.deviceModel?.model ?? null,
      architecture: row.architecture,
      cpuVendor: cpu?.vendor ?? null,
      cpuModel: cpu?.model ?? null,
      cpuCount: row.cpus.length,
      cpuCores: cores.length ? cores.reduce((sum, n) => sum + n, 0) : null,
      gpuVendor: gpu?.vendor ?? null,
      gpuModel: gpu?.model ?? null,
      gpuArchitecture: gpu?.architecture ?? null,
      gpuCount: row.gpus.length,
      gpuMemoryMb: gpu?.memoryTotalMb ?? null,
      memoryMb: row.memoryConfig?.totalSizeMb ?? null,
      storageDriveCount: row.storageDrives.length,
      storageBytes: Number(row.storageDrives.reduce((sum, drive) => sum + drive.sizeBytes, 0n)),
      teeCapable: server?.teeCapable ?? null,
      teeEnabled: server?.teeEnabled ?? null,
      vpcCapable: server?.vpcCapable ?? null,
      ecoMode: server?.ecoMode ?? null,
      isListed: server?.isListed ?? null,
      isInterruptible: server?.isInterruptible ?? null,
      hourlyPrice: server?.hourlyPrice?.toNumber() ?? null,
      floorHourlyPrice: server?.floorHourlyPrice?.toNumber() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  } catch {
    return null;
  }
}
