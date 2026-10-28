import { PLUGIN_PRISMA_CLIENT, type PluginDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';

import { LedgerRowSchema, LedgerRowsSchema, type LedgerRow } from './zone-acl-ledger.schemas';

const COLUMNS = `
  zone_id          AS "zoneId",
  user_id          AS "userId",
  role_id          AS "roleId",
  rule_id          AS "ruleId",
  wrapped_password AS "wrappedPassword",
  wrapped_enc_key  AS "wrappedEncKey",
  state`;

@Injectable()
export class ZoneAclLedgerRepository {
  constructor(@Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb) {}

  async findByZoneId(zoneId: string): Promise<LedgerRow | null> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${COLUMNS} FROM plugin_rediscloud_zone_acl.zone_acl_ledger WHERE zone_id = $1`,
      zoneId,
    );
    const row = rows[0];
    return row === undefined ? null : LedgerRowSchema.parse(row);
  }

  async listAll(): Promise<LedgerRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${COLUMNS} FROM plugin_rediscloud_zone_acl.zone_acl_ledger ORDER BY zone_id`,
    );
    return LedgerRowsSchema.parse(rows);
  }

  async upsertProvisioned(input: {
    zoneId: string;
    userId: string;
    roleId: string;
    ruleId: string;
    wrappedPassword: string;
    wrappedEncKey: string;
  }): Promise<void> {
    await this.db.$executeRawUnsafe(
      `INSERT INTO plugin_rediscloud_zone_acl.zone_acl_ledger
         (zone_id, user_id, role_id, rule_id, wrapped_password, wrapped_enc_key, state)
       VALUES ($1, $2, $3, $4, $5, $6, 'active')
       ON CONFLICT (zone_id) DO UPDATE SET
         user_id = $2,
         role_id = $3,
         rule_id = $4,
         wrapped_password = $5,
         wrapped_enc_key = $6,
         state = 'active',
         updated_at = now()`,
      input.zoneId,
      input.userId,
      input.roleId,
      input.ruleId,
      input.wrappedPassword,
      input.wrappedEncKey,
    );
  }

  async markTornDown(zoneId: string): Promise<void> {
    await this.db.$executeRawUnsafe(
      `UPDATE plugin_rediscloud_zone_acl.zone_acl_ledger SET
         state = 'torn_down',
         user_id = NULL,
         role_id = NULL,
         rule_id = NULL,
         wrapped_password = NULL,
         wrapped_enc_key = NULL,
         updated_at = now()
       WHERE zone_id = $1`,
      zoneId,
    );
  }
}
