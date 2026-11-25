// Proves 0003 applies through the plugin migrator and that the service's zone_site SQL matches the table.
// Needs DATABASE_URL on a disposable, Prisma-migrated Postgres; each test drops plugin_netris and its migration rows.
import { join } from 'path';

import { PluginMigrator } from '@hydrahost/plugin-runtime';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { netrisManifest } from '../../plugin';
import { NetrisVpcService } from '../netris-vpc.service';

const connectionString = process.env.DATABASE_URL;
if (connectionString === undefined || connectionString === '') {
  throw new Error('DATABASE_URL is required for the netris migration integration test');
}

const manifest = { ...netrisManifest, migrationsDir: join(__dirname, '..', '..', 'database', 'migrations') };
const quiet = { log: () => undefined, warn: () => undefined };

let pg: Client;

const reset = async () => {
  await pg.query('DROP SCHEMA IF EXISTS plugin_netris CASCADE');
  await pg.query('DELETE FROM _brokkr_plugin_migrations WHERE plugin_id = $1', [manifest.id]);
};

function serviceOverPg() {
  const db = {
    $queryRawUnsafe: async (sql: string, ...values: unknown[]) => (await pg.query(sql, values)).rows,
    $executeRawUnsafe: async (sql: string, ...values: unknown[]) => (await pg.query(sql, values)).rowCount ?? 0,
  };
  const service = Reflect.construct(NetrisVpcService, [db, {}, {}]);
  return {
    stored: (zoneId: string): Promise<number | null> =>
      Reflect.get(service, 'storedNetrisSiteId').call(service, zoneId),
    record: (zoneId: string, netrisSiteId: number): Promise<void> =>
      Reflect.get(service, 'recordNetrisSiteId').call(service, zoneId, netrisSiteId),
  };
}

beforeAll(async () => {
  pg = new Client({ connectionString });
  await pg.connect();
});

afterAll(async () => {
  await pg.end();
});

beforeEach(reset);
afterEach(reset);

describe('0003 zone_site', () => {
  it('applies 0001 to 0003 once and skips them on a second boot', async () => {
    const migrator = new PluginMigrator(connectionString, quiet);

    await migrator.applyAll([manifest]);
    await migrator.applyAll([manifest]);

    const applied = await pg.query<{ version: string }>(
      'SELECT version FROM _brokkr_plugin_migrations WHERE plugin_id = $1 ORDER BY version',
      [manifest.id],
    );
    expect(applied.rows.map((row) => row.version)).toEqual(['0001', '0002', '0003']);
    expect((await pg.query("SELECT to_regclass('plugin_netris.zone_site') AS t")).rows[0]?.t).toBe(
      'plugin_netris.zone_site',
    );
  });

  it('reads no id for an unmapped zone, stores one, and keeps it when a second record races in', async () => {
    await new PluginMigrator(connectionString, quiet).applyAll([manifest]);
    const { stored, record } = serviceOverPg();

    expect(await stored('zone-1')).toBeNull();

    await record('zone-1', 61);
    await record('zone-1', 77);

    expect(await stored('zone-1')).toBe(61);
    expect((await pg.query('SELECT 1 FROM plugin_netris.zone_site')).rows).toHaveLength(1);
  });
});
