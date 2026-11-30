import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../__test__/fresh-database';

const skip = !process.env.DATABASE_URL;

const migrationSql = readFileSync(
  join(
    __dirname,
    '../../../../../packages/database/prisma/migrations/20261108010000_backfill_device_role_extension_rows/migration.sql',
  ),
  'utf8',
);

// All seven MTI roles the migration backfills (Switch/Router/Pdu/Cdu also got a one-time pass from
// 20261014010000, which doesn't cover a device orphaned after that date).
const EXTENSIONS: { role: string; table: string }[] = [
  { role: 'Bridge', table: 'Bridge' },
  { role: 'RackBrush', table: 'RackBrush' },
  { role: 'PatchPanel', table: 'PatchPanel' },
  { role: 'Switch', table: 'Switch' },
  { role: 'Router', table: 'Router' },
  { role: 'PDU', table: 'Pdu' },
  { role: 'CDU', table: 'Cdu' },
];

const ORPHANS = EXTENSIONS.map((ext, i) => ({
  ...ext,
  device: `20261104-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
}));
const SOFT_DELETED_ORPHAN = '20261104-0000-4000-8001-000000000001';
const HEALTHY_ZCTRL = '20261104-0000-4000-8002-000000000001';
const HEALTHY_ZCTRL_EXTENSION = '20261104-0000-4000-8003-000000000001';
const NETWORK_SWITCH = '20261104-0000-4000-8004-000000000001';
const SERVER_DEVICE = '20261104-0000-4000-8005-000000000001';
const UNASSIGNED = '20261104-0000-4000-8006-000000000001';

let database: FreshDatabase;
let pg: Client;

async function extensionRows(table: string, deviceIds: string[]): Promise<{ id: string; deviceId: string }[]> {
  const { rows } = await pg.query<{ id: string; deviceId: string }>(
    `SELECT "id", "deviceId" FROM "${table}" WHERE "deviceId" = ANY($1) ORDER BY "deviceId"`,
    [deviceIds],
  );
  return rows;
}

describe.skipIf(skip)('backfill device role extension rows migration', () => {
  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_role_extension_backfill');
    pg = new Client({ connectionString: database.url });
    await pg.connect();
  }, 180_000);

  afterAll(async () => {
    await pg?.end();
    await database?.drop();
  }, 60_000);

  it('adds the missing extension row for each orphan device, leaves others alone, and is idempotent', async () => {
    await pg.query('BEGIN');
    try {
      const insertDevice = async (id: string, role: string | null, deletedAt: Date | null = null) =>
        pg.query(
          `INSERT INTO "Device" ("id", "name", "role", "deletedAt", "updatedAt") VALUES ($1, $1, $2::"DeviceRole", $3, now())`,
          [id, role, deletedAt],
        );

      for (const orphan of ORPHANS) await insertDevice(orphan.device, orphan.role);
      await insertDevice(SOFT_DELETED_ORPHAN, 'Bridge', new Date());
      await insertDevice(HEALTHY_ZCTRL, 'Bridge');
      await pg.query(`INSERT INTO "Bridge" ("id", "deviceId", "updatedAt") VALUES ($1, $2, now())`, [
        HEALTHY_ZCTRL_EXTENSION,
        HEALTHY_ZCTRL,
      ]);
      await insertDevice(NETWORK_SWITCH, 'NetworkSwitch');
      await insertDevice(SERVER_DEVICE, 'Server');
      await insertDevice(UNASSIGNED, null);

      await pg.query(migrationSql);

      for (const orphan of ORPHANS) {
        const rows = await extensionRows(orphan.table, [orphan.device]);
        expect(rows.map((r) => r.deviceId)).toEqual([orphan.device]);
      }
      expect((await extensionRows('Bridge', [SOFT_DELETED_ORPHAN])).length).toBe(1);
      expect(await extensionRows('Bridge', [HEALTHY_ZCTRL])).toEqual([
        { id: HEALTHY_ZCTRL_EXTENSION, deviceId: HEALTHY_ZCTRL },
      ]);
      for (const ext of EXTENSIONS) {
        expect(await extensionRows(ext.table, [NETWORK_SWITCH, SERVER_DEVICE, UNASSIGNED])).toEqual([]);
      }

      const snapshot = async () => {
        const all: { id: string; deviceId: string }[] = [];
        for (const ext of EXTENSIONS) {
          all.push(
            ...(await extensionRows(ext.table, [...ORPHANS.map((o) => o.device), SOFT_DELETED_ORPHAN, HEALTHY_ZCTRL])),
          );
        }
        return all;
      };
      const once = await snapshot();
      await pg.query(migrationSql);
      expect(await snapshot()).toEqual(once);
    } finally {
      await pg.query('ROLLBACK');
    }
  });
});
