import { type PluginDb, PLUGIN_PRISMA_CLIENT } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';

const ActiveZoneRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  uuidSuffix: z.string().nullable(),
  networkType: z.enum(['FLAT', 'VPC']),
  deletedAt: z.coerce.date().nullable(),
});

export type ActiveZone = z.infer<typeof ActiveZoneRowSchema>;

const PrefixRoleSchema = z.enum(['MANAGEMENT', 'PRIMARY', 'COMMON']);

export type PrefixRole = z.infer<typeof PrefixRoleSchema>;

const ZonePrefixRowSchema = z.object({ cidr: z.string(), role: PrefixRoleSchema });

export type ZonePrefix = z.infer<typeof ZonePrefixRowSchema>;

@Injectable()
export class BrokkrStateReader {
  constructor(@Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb) {}

  async assertZoneOwnedBy(zoneId: string, organizationId: string): Promise<void> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      'SELECT 1 FROM "Zone" WHERE id = $1 AND "organizationId" = $2 AND "deletedAt" IS NULL',
      zoneId,
      organizationId,
    );
    if (rows.length === 0) throw new NotFoundException('Zone not found');
  }

  async getActiveZones(): Promise<ActiveZone[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      'SELECT id, name, "uuidSuffix", "networkType", "deletedAt" FROM "Zone" WHERE "deletedAt" IS NULL',
    );
    return z.array(ActiveZoneRowSchema).parse(rows);
  }

  async getZoneById(zoneId: string): Promise<ActiveZone | null> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      'SELECT id, name, "uuidSuffix", "networkType", "deletedAt" FROM "Zone" WHERE id = $1 AND "deletedAt" IS NULL LIMIT 1',
      zoneId,
    );
    const zones = z.array(ActiveZoneRowSchema).parse(rows);
    return zones[0] ?? null;
  }

  async getZoneManagementPrefixes(zoneId: string): Promise<ZonePrefix[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      'SELECT text(prefix) AS cidr, role::text AS role FROM "Prefix" ' +
        "WHERE \"zoneId\" = $1 AND role IN ('MANAGEMENT', 'PRIMARY') AND status = 'ACTIVE' AND \"deletedAt\" IS NULL",
      zoneId,
    );
    return z.array(ZonePrefixRowSchema).parse(rows);
  }

  async getZoneVpcSubnets(zoneId: string): Promise<ZonePrefix[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      'SELECT text(prefix) AS cidr, role::text AS role FROM "Prefix" ' +
        'WHERE "zoneId" = $1 AND role = \'COMMON\' AND status = \'ACTIVE\' AND "deletedAt" IS NULL',
      zoneId,
    );
    return z.array(ZonePrefixRowSchema).parse(rows);
  }
}
