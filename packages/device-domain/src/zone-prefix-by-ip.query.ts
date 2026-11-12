import { Prisma, type PrismaClient } from '@repo/database';
import { z } from 'zod';

export interface ZonePrefix {
  id: string;
  prefix: string;
  role: string | null;
}

const ZonePrefixRowsSchema = z.array(
  z.object({ ipId: z.string(), prefixId: z.string(), prefix: z.string(), role: z.string().nullable() }),
);

/** Longest-match IPv4 prefix in the zone holding each IP's host, by IP id; zone-scoped since private CIDRs overlap. */
export async function loadZonePrefixByIp(
  prisma: Pick<PrismaClient, '$queryRaw'>,
  zoneId: string,
  ipIds: string[],
): Promise<Map<string, ZonePrefix>> {
  if (ipIds.length === 0) return new Map();
  // host() drops the stored connected mask (10.0.0.5/16) so a narrower prefix holding the host still matches.
  const rows = ZonePrefixRowsSchema.parse(
    await prisma.$queryRaw(Prisma.sql`
      SELECT DISTINCT ON (ip.id)
        ip.id AS "ipId", p.id AS "prefixId", p.prefix::text AS prefix,
        COALESCE(lower(p.role::text), r.slug) AS role
      FROM "IpAddress" ip
      JOIN "Prefix" p
        ON p."deletedAt" IS NULL
       AND p."zoneId" = ${zoneId}
       AND family(p.prefix) = 4
       AND host(ip.address)::inet <<= p.prefix
      LEFT JOIN "IpamPrefixVlanRole" r ON r.id = p."prefixRoleId"
      WHERE ip.id IN (${Prisma.join(ipIds)})
        AND family(ip.address) = 4
      ORDER BY ip.id, masklen(p.prefix) DESC
    `),
  );
  return new Map(rows.map((r) => [r.ipId, { id: r.prefixId, prefix: r.prefix, role: r.role }]));
}
