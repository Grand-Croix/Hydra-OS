import { Prisma } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';

export type ZonePrefix = { id: string; prefix: string; role: string | null };

// longest-match ipv4 prefix per ip; zone-scoped since private cidrs overlap across an org's zones.
// IpAddress has no FK to Prefix, so containment is resolved in SQL
export async function loadZonePrefixByIp(
  prisma: PrismaClient,
  zoneId: string,
  ipIds: string[],
): Promise<Map<string, ZonePrefix>> {
  if (ipIds.length === 0) return new Map();

  const rows = await prisma.$queryRaw<Array<{ ipId: string; prefixId: string; prefix: string; role: string | null }>>(
    Prisma.sql`
      SELECT DISTINCT ON (ip.id) ip.id AS "ipId", p.id AS "prefixId", p.prefix::text AS prefix, r.slug AS role
      FROM "IpAddress" ip
      JOIN "Prefix" p
        ON p."deletedAt" IS NULL
       AND p."zoneId" = ${zoneId}
       AND family(p.prefix) = 4
       AND ip.address <<= p.prefix
      LEFT JOIN "IpamPrefixVlanRole" r ON r.id = p."prefixRoleId"
      WHERE ip.id IN (${Prisma.join(ipIds)})
        AND family(ip.address) = 4
      ORDER BY ip.id, masklen(p.prefix) DESC
    `,
  );

  return new Map(rows.map((r) => [r.ipId, { id: r.prefixId, prefix: r.prefix, role: r.role }]));
}
