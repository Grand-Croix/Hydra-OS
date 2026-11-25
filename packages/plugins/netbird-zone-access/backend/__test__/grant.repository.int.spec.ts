import { randomUUID } from 'crypto';
import type { PluginDb } from '@hydrahost/plugin-sdk';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { GrantRepository } from '../grant.repository';
import { resetPluginSchema } from './plugin-schema';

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

const HOUR = 3_600_000;

describe('GrantRepository against Postgres', () => {
  const client = new Client({ connectionString });
  const org = randomUUID();
  const otherOrg = randomUUID();
  const zoneA = randomUUID();
  const zoneB = randomUUID();
  const otherZone = randomUUID();
  const zones: string[] = [zoneA, zoneB, otherZone];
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
    await client.query('BEGIN');
    await resetPluginSchema(client);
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
    await client.query('ROLLBACK');
    await client.end();
  });

  it('lists the active grants of the zones of every organization, scoped by zone, without expired or revoked ones', async () => {
    const now = Date.now();
    const activeA = await grant(zoneA, new Date(now + 2 * HOUR));
    const activeB = await grant(zoneB, new Date(now + HOUR));
    await grant(zoneA, new Date(now - HOUR));
    const revoked = await grant(zoneA, new Date(now + HOUR));
    await repository.markRevoked(revoked.id);
    const activeOther = await grant(otherZone, new Date(now + 3 * HOUR));

    const all = (await repository.listActive()).filter((row) => zones.includes(row.zoneId));
    expect(all.map((row) => row.id).sort()).toEqual([activeA.id, activeB.id, activeOther.id].sort());

    const scoped = await repository.listActive(zoneA);
    expect(scoped.map((row) => row.id)).toEqual([activeA.id]);
  });
});
