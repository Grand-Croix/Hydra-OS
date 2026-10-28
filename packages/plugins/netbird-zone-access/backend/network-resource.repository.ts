import { PLUGIN_PRISMA_CLIENT, type PluginDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';

import { NetworkResourceListSchema, type NetworkResourceRow } from '../schemas';

const SELECT_COLUMNS = 'zone_id AS "zoneId", address, external_id AS "externalId"';
const TABLE = 'plugin_netbird_zone_access.network_resources';

@Injectable()
export class NetworkResourceRepository {
  constructor(@Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb) {}

  async listByZone(zoneId: string): Promise<NetworkResourceRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${SELECT_COLUMNS} FROM ${TABLE} WHERE zone_id = $1::uuid ORDER BY address`,
      zoneId,
    );
    return NetworkResourceListSchema.parse(rows);
  }

  async upsert(zoneId: string, address: string, externalId: string): Promise<void> {
    await this.db.$executeRawUnsafe(
      `INSERT INTO ${TABLE} (zone_id, address, external_id) VALUES ($1::uuid, $2, $3) ` +
        `ON CONFLICT (zone_id, address) DO UPDATE SET external_id = EXCLUDED.external_id`,
      zoneId,
      address,
      externalId,
    );
  }

  async delete(zoneId: string, address: string): Promise<void> {
    await this.db.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE zone_id = $1::uuid AND address = $2`, zoneId, address);
  }
}
