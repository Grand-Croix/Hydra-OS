import type { PrismaClient } from '@repo/database';

/**
 * CONNECTED cables landing on a device's front or rear ports. Decommissioning a patch panel under a live
 * run would orphan it; PLANNED cables are not run yet and DECOMMISSIONING ones are already coming out.
 */
export async function countConnectedPatchPortCables(
  prisma: Pick<PrismaClient, '$queryRaw'>,
  deviceId: string,
): Promise<number> {
  const [row] = await prisma.$queryRaw<{ cables: bigint }[]>`
    SELECT count(DISTINCT t."cableId") AS cables
    FROM (
      SELECT id, 'FRONT_PORT'::"CableTerminationType" AS type FROM "FrontPort" WHERE "deviceId" = ${deviceId}
      UNION ALL
      SELECT id, 'REAR_PORT'::"CableTerminationType" AS type FROM "RearPort" WHERE "deviceId" = ${deviceId}
    ) p
    JOIN "CableTermination" t ON t."terminationType" = p.type AND t."terminationId" = p.id
    JOIN "Cable" c ON c.id = t."cableId" AND c.status = 'CONNECTED' AND c."deletedAt" IS NULL`;
  return Number(row?.cables ?? 0);
}
