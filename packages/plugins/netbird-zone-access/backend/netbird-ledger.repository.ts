import { PLUGIN_PRISMA_CLIENT, type PluginDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { type LedgerKind, LedgerListResponseSchema, type LedgerRow, LedgerRowSchema } from '../schemas';

const SELECT_COLUMNS =
  'id, zone_id AS "zoneId", kind, external_id AS "externalId", created_at AS "createdAt", updated_at AS "updatedAt"';

const ZoneIdRowsSchema = z.array(z.object({ zoneId: z.string().uuid() }));

@Injectable()
export class LedgerRepository {
  constructor(@Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb) {}

  async get(zoneId: string, kind: LedgerKind): Promise<LedgerRow | null> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${SELECT_COLUMNS} FROM plugin_netbird_zone_access.external_id_ledger WHERE zone_id = $1 AND kind = $2`,
      zoneId,
      kind,
    );
    return LedgerListResponseSchema.parse(rows)[0] ?? null;
  }

  async listAll(zoneId: string): Promise<LedgerRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${SELECT_COLUMNS} FROM plugin_netbird_zone_access.external_id_ledger WHERE zone_id = $1 ORDER BY created_at DESC`,
      zoneId,
    );
    return LedgerListResponseSchema.parse(rows);
  }

  async listByKind(kind: LedgerKind): Promise<LedgerRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${SELECT_COLUMNS} FROM plugin_netbird_zone_access.external_id_ledger WHERE kind = $1 ORDER BY zone_id`,
      kind,
    );
    return LedgerListResponseSchema.parse(rows);
  }

  async listZoneIds(kinds: readonly LedgerKind[]): Promise<string[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      'SELECT DISTINCT zone_id AS "zoneId" FROM plugin_netbird_zone_access.external_id_ledger WHERE kind = ANY($1::text[]) ORDER BY 1',
      kinds,
    );
    return ZoneIdRowsSchema.parse(rows).map((row) => row.zoneId);
  }

  async upsert(zoneId: string, kind: LedgerKind, externalId: string): Promise<LedgerRow> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `INSERT INTO plugin_netbird_zone_access.external_id_ledger (zone_id, kind, external_id) VALUES ($1, $2, $3) ` +
        `ON CONFLICT (zone_id, kind) DO UPDATE SET external_id = EXCLUDED.external_id, updated_at = now() ` +
        `RETURNING ${SELECT_COLUMNS}`,
      zoneId,
      kind,
      externalId,
    );
    return LedgerRowSchema.parse(rows[0]);
  }

  async delete(zoneId: string, kind: LedgerKind): Promise<void> {
    await this.db.$executeRawUnsafe(
      'DELETE FROM plugin_netbird_zone_access.external_id_ledger WHERE zone_id = $1 AND kind = $2',
      zoneId,
      kind,
    );
  }
}
