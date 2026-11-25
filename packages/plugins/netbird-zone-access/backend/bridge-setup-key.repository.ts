import { PLUGIN_PRISMA_CLIENT, type PluginDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { type BridgeSetupKeyRow, BridgeSetupKeyRowSchema } from '../schemas';

const TABLE = 'plugin_netbird_zone_access.bridge_setup_keys';
const SELECT_COLUMNS = 'zone_id AS "zoneId", bridge_id AS "bridgeId", external_id AS "externalId"';

const ZctrlSetupKeyListSchema = z.array(BridgeSetupKeyRowSchema);
const ZoneIdRowsSchema = z.array(z.object({ zoneId: z.string().uuid() }));

@Injectable()
export class ZctrlSetupKeyRepository {
  constructor(@Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb) {}

  async insert(zoneId: string, bridgeId: string, externalId: string): Promise<void> {
    await this.db.$executeRawUnsafe(
      `INSERT INTO ${TABLE} (zone_id, bridge_id, external_id) VALUES ($1::uuid, $2::uuid, $3)`,
      zoneId,
      bridgeId,
      externalId,
    );
  }

  async listOlder(zoneId: string, bridgeId: string, externalId: string): Promise<BridgeSetupKeyRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${SELECT_COLUMNS} FROM ${TABLE} WHERE zone_id = $1::uuid AND bridge_id = $2::uuid ` +
        `AND seq < (SELECT seq FROM ${TABLE} WHERE external_id = $3) ORDER BY seq`,
      zoneId,
      bridgeId,
      externalId,
    );
    return ZctrlSetupKeyListSchema.parse(rows);
  }

  async listByZone(zoneId: string): Promise<BridgeSetupKeyRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${SELECT_COLUMNS} FROM ${TABLE} WHERE zone_id = $1::uuid ORDER BY seq`,
      zoneId,
    );
    return ZctrlSetupKeyListSchema.parse(rows);
  }

  async listZoneIds(): Promise<string[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT DISTINCT zone_id AS "zoneId" FROM ${TABLE} ORDER BY 1`,
    );
    return ZoneIdRowsSchema.parse(rows).map((row) => row.zoneId);
  }

  async delete(externalId: string): Promise<void> {
    await this.db.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE external_id = $1`, externalId);
  }
}
