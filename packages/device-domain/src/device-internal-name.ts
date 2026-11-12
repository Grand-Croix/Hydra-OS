import { Prisma } from '@repo/database';

// names the device `{prefix}-{nnnn}-{zone uuidSuffix}` unless it already has a name or no zone.
// must run in the transaction that commits the role: the fn's advisory lock is held until commit.
export async function assignInternalName(
  tx: Pick<Prisma.TransactionClient, '$executeRaw'>,
  deviceId: string,
  prefix: string | undefined,
): Promise<void> {
  if (!prefix) return;
  await tx.$executeRaw(Prisma.sql`
    UPDATE "Device" SET "internalName" = next_device_internal_name("zoneId", ${prefix}), "updatedAt" = now()
    WHERE id = ${deviceId} AND "internalName" IS NULL AND "zoneId" IS NOT NULL`);
}
