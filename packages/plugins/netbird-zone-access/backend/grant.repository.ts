import { PLUGIN_PRISMA_CLIENT, type PluginDb } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';

import { GrantListResponseSchema, GrantRowSchema, type GrantRow } from '../schemas';

function columns(prefix = ''): string {
  return `
  ${prefix}id,
  ${prefix}zone_id            AS "zoneId",
  ${prefix}requested_by       AS "requestedBy",
  ${prefix}requested_by_email AS "requestedByEmail",
  ${prefix}group_id           AS "groupId",
  ${prefix}policy_id          AS "policyId",
  ${prefix}setup_key_id       AS "setupKeyId",
  ${prefix}created_at         AS "createdAt",
  ${prefix}expires_at         AS "expiresAt",
  ${prefix}revoked_at         AS "revokedAt"`;
}

const COLUMNS = columns();

const TABLE = 'plugin_netbird_zone_access.grants';

@Injectable()
export class GrantRepository {
  constructor(@Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PluginDb) {}

  async create(input: {
    zoneId: string;
    requestedBy: string;
    requestedByEmail: string | null;
    groupId: string;
    policyId: string;
    setupKeyId: string;
    expiresAt: Date;
  }): Promise<GrantRow> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `INSERT INTO ${TABLE}
         (zone_id, requested_by, requested_by_email, group_id, policy_id, setup_key_id, expires_at)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
       RETURNING ${COLUMNS}`,
      input.zoneId,
      input.requestedBy,
      input.requestedByEmail,
      input.groupId,
      input.policyId,
      input.setupKeyId,
      input.expiresAt,
    );
    return GrantRowSchema.parse(rows[0]);
  }

  async listActive(organizationId: string, zoneId?: string): Promise<GrantRow[]> {
    const clauses = ['z."organizationId" = $1', 'g.revoked_at IS NULL', 'g.expires_at > now()'];
    const params: unknown[] = [organizationId];
    if (zoneId) {
      params.push(zoneId);
      clauses.push(`g.zone_id = $${params.length}::uuid`);
    }
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${columns('g.')} FROM ${TABLE} g JOIN "Zone" z ON z.id = g.zone_id::text ` +
        `WHERE ${clauses.join(' AND ')} ORDER BY g.created_at DESC`,
      ...params,
    );
    return GrantListResponseSchema.parse(rows);
  }

  async findById(id: string): Promise<GrantRow | null> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(`SELECT ${COLUMNS} FROM ${TABLE} WHERE id = $1::uuid`, id);
    return rows[0] ? GrantRowSchema.parse(rows[0]) : null;
  }

  async findActiveByZone(zoneId: string): Promise<GrantRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${COLUMNS} FROM ${TABLE} WHERE zone_id = $1::uuid AND revoked_at IS NULL ORDER BY created_at DESC`,
      zoneId,
    );
    return GrantListResponseSchema.parse(rows);
  }

  async findExpiredUnrevoked(): Promise<GrantRow[]> {
    const rows = await this.db.$queryRawUnsafe<unknown[]>(
      `SELECT ${COLUMNS} FROM ${TABLE} WHERE revoked_at IS NULL AND expires_at <= now() ORDER BY expires_at ASC`,
    );
    return GrantListResponseSchema.parse(rows);
  }

  async markRevoked(id: string): Promise<void> {
    await this.db.$executeRawUnsafe(
      `UPDATE ${TABLE} SET revoked_at = now() WHERE id = $1::uuid AND revoked_at IS NULL`,
      id,
    );
  }
}
