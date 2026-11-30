// proves a plugin whose onModuleInit reads its own table boots on a fresh database once the boot helper ran.
// needs Postgres from DATABASE_URL or E2E_DATABASE_SERVER_URL, else starts one in Docker.
import type { PluginManifest } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Module, type OnModuleInit, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFreshDatabase, type FreshDatabase } from '../../../__test__/fresh-database';
import { applyEnabledPluginMigrations } from '../plugin-migrations';

const FIXTURE_DB_URL = Symbol('FIXTURE_DB_URL');

const fixtureManifest: PluginManifest = {
  id: 'boot-fixture',
  version: '0.0.0',
  schemaName: 'plugin_boot_fixture',
  migrationsDir: path.join(__dirname, 'fixtures', 'boot-fixture-migrations'),
};

@Injectable()
class FixtureItemsReader implements OnModuleInit {
  names: string[] = [];

  constructor(@Inject(FIXTURE_DB_URL) private readonly url: string) {}

  async onModuleInit(): Promise<void> {
    const client = new pg.Client({ connectionString: this.url });
    await client.connect();
    try {
      const result = await client.query<{ name: string }>('SELECT name FROM plugin_boot_fixture.items ORDER BY name');
      this.names = result.rows.map((row) => row.name);
    } finally {
      await client.end();
    }
  }
}

function fixturePluginModule(url: string): Type<unknown> {
  @Module({ providers: [{ provide: FIXTURE_DB_URL, useValue: url }, FixtureItemsReader] })
  class FixturePluginModule {}
  return FixturePluginModule;
}

describe.sequential('plugin migrations at hub boot (integration)', () => {
  let database: FreshDatabase;

  beforeAll(async () => {
    database = await createFreshDatabase('hydraos_plugin_boot');
  }, 180_000);

  afterAll(async () => {
    await database?.drop();
  }, 60_000);

  it('fails init when a plugin reads its own table before its migrations ran', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [fixturePluginModule(database.url)] }).compile();

    await expect(moduleRef.init()).rejects.toThrow(/relation "plugin_boot_fixture\.items" does not exist/);
  });

  it('boots the plugin once the boot helper has migrated the enabled entries', async () => {
    await applyEnabledPluginMigrations([{ enabled: true, plugin: fixtureManifest }], { DATABASE_URL: database.url });
    const moduleRef = await Test.createTestingModule({ imports: [fixturePluginModule(database.url)] }).compile();

    await moduleRef.init();

    expect(moduleRef.get(FixtureItemsReader, { strict: false }).names).toEqual(['seeded by migration']);
    await moduleRef.close();
  });
});
