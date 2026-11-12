import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import type { PluginDb } from '@hydrahost/plugin-sdk';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { GrantRepository } from '../grant.repository';

const connectionString = process.env.DATABASE_URL;
if (connectionString === undefined || connectionString === '') {
  throw new Error('DATABASE_URL is required for the grant repository integration test');
}

const rowsSchema = z.array(z.record(z.string(), z.unknown()));

function pluginDb(client: Client): PluginDb {
  return {
    $queryRawUnsafe: async <T>(query: string, ...values: unknown[]): Promise<T> => {
      const { rows }: { rows: unknown } = await client.query(query, values);
      return z.custom<T>((value) => rowsSchema.safeParse(value).success).parse(rows);
    },
    $executeRawUnsafe: async (query: string, ...values: unknown[]) => (await client.query(query, values)).rowCount ?? 0,
  };
}

const MIGRATION = join(__dirname, '..', '..', 'database', 'migrations', '0001_create_ledgers.sql');
const HOUR = 3_600_000;

// "Zone".id is TEXT while grants.zone_id is UUID, so the join only runs against the real schema.
describe('GrantRepository against Postgres', () => {
  const client = new Client({ connectionString });
  const org = randomUUID();
  const otherOrg = randomUUID();
  const zoneA = randomUUID();
  const zoneB = randomUUID();
  const otherZone = randomUUID();
  const zones = [zoneA, zoneB, otherZone];
  let repository: GrantRepository;

  function grant(zoneId: string, expiresAt: Date) {
    return repository.create({
      zoneId,
      requestedBy: 'user-1',
      requestedByEmail: 'user@example.com',
      groupId: 'grp',
      policyId: 'pol',
      setupKeyId: 'sk',
      expiresAt,
    });
  }

  beforeAll(async () => {
    await client.connect();
    await client.query('CREATE SCHEMA IF NOT EXISTS plugin_netbird_zone_access');
    const { rows } = await client.query(`SELECT to_regclass('plugin_netbird_zone_access.grants') AS exists`);
    if (rows[0]?.exists === null) await client.query(readFileSync(MIGRATION, 'utf8'));
    await client.query(
      `INSERT INTO "Organization" (id, name, "tenantType") VALUES ($1, 'Acme', 'DemandCustomer'), ($2, 'Other', 'DemandCustomer')`,
      [org, otherOrg],
    );
    await client.query(
      `INSERT INTO "Zone" (id, name, "organizationId", "updatedAt")
       VALUES ($1, 'z-a', $4, now()), ($2, 'z-b', $4, now()), ($3, 'z-other', $5, now())`,
      [zoneA, zoneB, otherZone, org, otherOrg],
    );
    repository = new GrantRepository(pluginDb(client));
  });

  afterAll(async () => {
    await client.query('DELETE FROM plugin_netbird_zone_access.grants WHERE zone_id = ANY($1::uuid[])', [zones]);
    await client.query('DELETE FROM "Zone" WHERE id = ANY($1)', [zones]);
    await client.query('DELETE FROM "Organization" WHERE id = ANY($1)', [[org, otherOrg]]);
    await client.end();
  });

  it("lists the org's active grants, scoped by zone, without expired, revoked or other-org grants", async () => {
    const now = Date.now();
    const activeA = await grant(zoneA, new Date(now + 2 * HOUR));
    const activeB = await grant(zoneB, new Date(now + HOUR));
    await grant(zoneA, new Date(now - HOUR));
    const revoked = await grant(zoneA, new Date(now + HOUR));
    await repository.markRevoked(revoked.id);
    await grant(otherZone, new Date(now + HOUR));

    const all = await repository.listActive(org);
    expect(all.map((row) => row.id).sort()).toEqual([activeA.id, activeB.id].sort());

    const scoped = await repository.listActive(org, zoneA);
    expect(scoped.map((row) => row.id)).toEqual([activeA.id]);
  });
});
