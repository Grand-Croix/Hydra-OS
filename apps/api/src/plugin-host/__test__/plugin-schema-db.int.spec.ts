// proves a factory client against the Postgres at DATABASE_URL reports the pinned search_path and cannot
// reach a core table by its bare name.
import { ConfigService } from '@nestjs/config';
import { afterAll, describe, expect, it } from 'vitest';

import { PluginSchemaDbFactory } from '../plugin-schema-db.factory';

const skip = !process.env.DATABASE_URL;

describe.skipIf(skip)('PluginSchemaDbFactory on Postgres', () => {
  const factory = new PluginSchemaDbFactory(new ConfigService());

  afterAll(async () => {
    await factory.onApplicationShutdown();
  });

  it('pins search_path and fails a bare core table name', async () => {
    const db = factory.clientFor('hello-world', 'plugin_hello_world');
    await factory.onApplicationBootstrap();

    await expect(db.$queryRaw`SHOW search_path`).resolves.toEqual([{ search_path: 'plugin_hello_world' }]);
    await expect(db.$queryRaw`SELECT 1 FROM "Device" LIMIT 1`).rejects.toThrow('relation "Device" does not exist');
    await expect(db.$queryRaw`SELECT 1 AS one FROM public."Device" LIMIT 1`).resolves.toBeDefined();
  }, 30_000);
});
