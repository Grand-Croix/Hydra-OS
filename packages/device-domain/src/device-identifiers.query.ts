import type { Prisma, PrismaClient } from '@repo/database';

export interface DeviceIdentifiers {
  systemSerial?: string | null;
  chassisSerial?: string | null;
  assetTag?: string | null;
}

export type DeviceIdentifierField = keyof DeviceIdentifiers;

const IDENTIFIER_LABELS: Record<DeviceIdentifierField, string> = {
  systemSerial: 'system serial',
  chassisSerial: 'chassis serial',
  assetTag: 'asset tag',
};

/** Searches every org: serials name physical hardware, and the asset tag index is global. */
export async function findTakenDeviceIdentifier(
  prisma: Pick<PrismaClient, 'device'> | Prisma.TransactionClient,
  { systemSerial, chassisSerial, assetTag }: DeviceIdentifiers,
  excludeDeviceId?: string,
): Promise<DeviceIdentifierField | null> {
  const wanted: Prisma.DeviceWhereInput[] = [
    ...(systemSerial ? [{ systemSerial }] : []),
    ...(chassisSerial ? [{ chassisSerial }] : []),
    ...(assetTag ? [{ assetTag }] : []),
  ];
  if (wanted.length === 0) return null;

  const collision = await prisma.device.findFirst({
    where: { deletedAt: null, ...(excludeDeviceId ? { id: { not: excludeDeviceId } } : {}), OR: wanted },
    select: { systemSerial: true, chassisSerial: true, assetTag: true },
  });
  if (!collision) return null;
  if (systemSerial && collision.systemSerial === systemSerial) return 'systemSerial';
  if (chassisSerial && collision.chassisSerial === chassisSerial) return 'chassisSerial';
  return 'assetTag';
}

/** No unique index backs these columns, so a writer takes this lock in its transaction before it checks and saves. */
export async function lockDeviceIdentifiers(
  tx: Prisma.TransactionClient,
  identifiers: DeviceIdentifiers,
): Promise<void> {
  const fields: DeviceIdentifierField[] = ['systemSerial', 'chassisSerial', 'assetTag'];
  const keys = fields
    .flatMap((field) => {
      const value = identifiers[field];
      return value ? [`device-identifier:${field}:${value}`] : [];
    })
    .sort();
  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  }
}

export function takenDeviceIdentifierMessage(field: DeviceIdentifierField): string {
  return `Another device already has this ${IDENTIFIER_LABELS[field]}`;
}
