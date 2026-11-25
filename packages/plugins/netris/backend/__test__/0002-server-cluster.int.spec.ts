// Proves 0002 applies through the plugin migrator and that the service's server_cluster SQL matches the table.
// Needs DATABASE_URL on a disposable, Prisma-migrated Postgres; each test drops plugin_netris and its migration rows.
import { join } from 'path';

import { PluginMigrator } from '@hydrahost/plugin-runtime';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { netrisManifest } from '../../plugin';
import { NetrisDeviceService } from '../netris-device.service';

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
  const service = Reflect.construct(NetrisDeviceService, [db, {}, {}, {}]);
  return {
    stored: (clusterId: string): Promise<number | null> =>
      Reflect.get(service, 'storedNetrisClusterId').call(service, clusterId),
    record: (clusterId: string, netrisId: number): Promise<void> =>
      Reflect.get(service, 'recordNetrisClusterId').call(service, clusterId, netrisId),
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

describe('0002 server_cluster', () => {
  it('applies every migration once and skips them on a second boot', async () => {
    const migrator = new PluginMigrator(connectionString, quiet);

    await migrator.applyAll([manifest]);
    await migrator.applyAll([manifest]);

    const applied = await pg.query<{ version: string }>(
      'SELECT version FROM _brokkr_plugin_migrations WHERE plugin_id = $1 ORDER BY version',
      [manifest.id],
    );
    expect(applied.rows.map((row) => row.version)).toEqual(['0001', '0002', '0003']);
    expect((await pg.query("SELECT to_regclass('plugin_netris.server_cluster') AS t")).rows[0]?.t).toBe(
      'plugin_netris.server_cluster',
    );
  });

  it('reads no id for an unmapped cluster, stores one, and replaces it on the next record', async () => {
    await new PluginMigrator(connectionString, quiet).applyAll([manifest]);
    const { stored, record } = serviceOverPg();

    expect(await stored('cluster-1')).toBeNull();

    await record('cluster-1', 61);
    expect(await stored('cluster-1')).toBe(61);
    const first = await pg.query<{ updated_at: Date }>(
      "SELECT updated_at FROM plugin_netris.server_cluster WHERE cluster_id = 'cluster-1'",
    );

    await pg.query("UPDATE plugin_netris.server_cluster SET updated_at = updated_at - interval '1 hour'");
    await record('cluster-1', 77);

    expect(await stored('cluster-1')).toBe(77);
    const rows = await pg.query<{ updated_at: Date }>('SELECT updated_at FROM plugin_netris.server_cluster');
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.updated_at.getTime()).toBeGreaterThanOrEqual(first.rows[0]?.updated_at.getTime() ?? 0);
  });
});
