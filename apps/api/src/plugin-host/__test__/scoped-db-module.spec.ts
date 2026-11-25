// proves the per-plugin db module hands out the host client on the db:full capability alone (never the manifest
// declaration), a factory client only with a schemaName, and a throwing stand-in otherwise, with stub client and factory.
import {
  PLUGIN_PRISMA_CLIENT,
  PLUGIN_SCHEMA_DB,
  type PluginDb,
  type PluginManifest,
  type PluginSchemaTransactionalDb,
} from '@hydrahost/plugin-sdk';
import { Global, Inject, Injectable, Module, type DynamicModule, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaClient } from '../../prisma/prisma.client';
import { PluginSchemaDbFactory } from '../plugin-schema-db.factory';

vi.mock('@hydrahost/plugins-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@hydrahost/plugins-config')>();
  const capabilities = new Map([
    ['granted', { gates: [], csp: {}, dataAccess: true }],
    ['denied', { gates: [], csp: {}, dataAccess: false }],
  ]);
  return { ...actual, pluginCapabilities: capabilities };
});

const hostClient = { $queryRawUnsafe: vi.fn(), $executeRawUnsafe: vi.fn() };
const schemaClient = { $queryRaw: vi.fn(), $executeRaw: vi.fn(), $transaction: vi.fn() };
const clientFor = vi.fn().mockReturnValue(schemaClient);

@Global()
@Module({
  providers: [
    { provide: PrismaClient, useValue: hostClient },
    { provide: PluginSchemaDbFactory, useValue: { clientFor } },
  ],
  exports: [PrismaClient, PluginSchemaDbFactory],
})
class HostStubModule {}

@Injectable()
class PluginProbe {
  constructor(
    @Inject(PLUGIN_PRISMA_CLIENT) readonly db: PluginDb,
    @Inject(PLUGIN_SCHEMA_DB) readonly schemaDb: PluginSchemaTransactionalDb,
  ) {}
}

describe('AppModule.scopedDbModule', () => {
  const savedEnv = { ...process.env };
  let scopedDbModule: (pluginId: string, manifest: Pick<PluginManifest, 'schemaName' | 'dataAccess'>) => DynamicModule;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL ??= 'postgresql://stub:stub@localhost:5432/stub';
    process.env.REDIS_URL = 'redis://localhost:6379';
    for (const k of ['BASE_URL', 'S3_ENDPOINT_URL']) process.env[k] ??= 'http://localhost';
    for (const k of ['HH_ENV', 'HYDRAOS_HUB_PRIVATE_KEY', 'S3_ACCESS_KEY_ID', 'S3_BUCKET', 'S3_SECRET_ACCESS_KEY']) {
      process.env[k] ??= 'stub';
    }
    for (const k of ['BETTER_AUTH_SECRET', 'DEVICE_TOKEN_PEPPER']) process.env[k] ??= 'stub';
    const { AppModule } = await import('../../app.module');
    scopedDbModule = AppModule['scopedDbModule'];
  }, 60_000);

  afterAll(() => {
    process.env = savedEnv;
  });

  async function probe(pluginId: string, manifest: Pick<PluginManifest, 'schemaName' | 'dataAccess'>) {
    @Module({ imports: [scopedDbModule(pluginId, manifest)], providers: [PluginProbe] })
    class PluginModule {}
    const plugin: Type<unknown> = PluginModule;
    const moduleRef = await Test.createTestingModule({ imports: [HostStubModule, plugin] }).compile();
    await moduleRef.init();
    const instance = moduleRef.get(PluginProbe, { strict: false });
    await moduleRef.close();
    return instance;
  }

  it('gives the host client with dataAccess full', async () => {
    const instance = await probe('granted', { schemaName: 'plugin_granted', dataAccess: 'full' });
    expect(instance.db).toBe(hostClient);
  });

  it('gives a throwing proxy without the declaration', async () => {
    const instance = await probe('denied', { schemaName: undefined });
    expect(() => instance.db.$queryRawUnsafe('SELECT 1')).toThrow(
      'Plugin "denied" injects PLUGIN_PRISMA_CLIENT without dataAccess: \'full\' in its manifest and the db:full grant',
    );
    expect(() => instance.schemaDb.$queryRaw`SELECT 1`).toThrow(
      'Plugin "denied" has no schemaName, so PLUGIN_SCHEMA_DB is not available',
    );
  });

  it('gives the host client from the capability map when the manifest declares nothing', async () => {
    const instance = await probe('granted', { schemaName: undefined });
    expect(instance.db).toBe(hostClient);
  });

  it('gives a throwing proxy when the capability is denied despite the manifest declaration', async () => {
    const instance = await probe('denied', { schemaName: undefined, dataAccess: 'full' });
    expect(() => instance.db.$queryRawUnsafe('SELECT 1')).toThrow(
      'Plugin "denied" injects PLUGIN_PRISMA_CLIENT without dataAccess: \'full\' in its manifest and the db:full grant',
    );
  });

  it('gives the factory client with a schemaName', async () => {
    const instance = await probe('denied', { schemaName: 'plugin_denied' });
    expect(instance.schemaDb).toBe(schemaClient);
    expect(clientFor).toHaveBeenCalledWith('denied', 'plugin_denied');
  });
});
