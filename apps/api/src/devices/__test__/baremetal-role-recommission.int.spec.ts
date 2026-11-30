import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../__test__/fresh-database';

const CHECK_VIOLATION = '23514';
const DEVICE_ID = '11111111-1111-1111-1111-111111111111';

describe('Device.role write-once re-commission trigger (real migrated Postgres)', () => {
  let database: FreshDatabase | undefined;
  let client: pg.Client;

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_recommission');
    client = new pg.Client({ connectionString: database.url });
    await client.connect();
  }, 180_000);

  beforeEach(async () => {
    await client.query(
      `INSERT INTO "Device" (id, name, "updatedAt", role, status) VALUES ($1, 'recommission-dev', now(), 'Server', 'PLANNED')`,
      [DEVICE_ID],
    );
  });

  afterEach(async () => {
    await client.query(`DELETE FROM "Changelog" WHERE pk=$1`, [DEVICE_ID]);
    await client.query(`DELETE FROM "Device" WHERE id=$1`, [DEVICE_ID]);
  });

  afterAll(async () => {
    await client?.end().catch(() => undefined);
    await database?.drop();
  }, 60_000);

  it('RAISEs check_violation on Server->Bridge (write-once invariant intact)', async () => {
    await expect(client.query(`UPDATE "Device" SET role='Bridge' WHERE id=$1`, [DEVICE_ID])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });

});
