import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import type { Client } from 'pg';

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'database', 'migrations');

export async function resetPluginSchema(client: Client): Promise<void> {
  await client.query('DROP SCHEMA IF EXISTS plugin_netbird_zone_access CASCADE');
  await client.query('CREATE SCHEMA plugin_netbird_zone_access');
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
  for (const file of files) {
    await client.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
}
