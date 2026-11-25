// proves the two denied db tokens throw their message on any member read, client call or model delegate alike,
// and stay inert under the probes Nest, `await` and test tooling make on a provider value.
import { describe, expect, it } from 'vitest';

import { deniedPrismaClient, missingSchemaDb } from '../plugin-db-proxies';

const DENIED_FULL =
  'Plugin "hello-world" injects PLUGIN_PRISMA_CLIENT without dataAccess: \'full\' in its manifest and the db:full grant';
const MISSING_SCHEMA = 'Plugin "nomad" has no schemaName, so PLUGIN_SCHEMA_DB is not available';

const PROBES = [
  'then',
  'catch',
  'finally',
  'constructor',
  'toJSON',
  'toString',
  'valueOf',
  'inspect',
  'asymmetricMatch',
  'nodeType',
  '$$typeof',
  'onModuleInit',
  'onModuleDestroy',
  'onApplicationBootstrap',
  'beforeApplicationShutdown',
  'onApplicationShutdown',
];

describe('denied plugin db tokens', () => {
  it('throws the denied message on any client method of the full-client proxy', () => {
    const db = deniedPrismaClient('hello-world');
    expect(() => db.$queryRawUnsafe('SELECT 1')).toThrow(DENIED_FULL);
    expect(() => db.$executeRawUnsafe('SELECT 1')).toThrow(DENIED_FULL);
  });

  it('throws the denied message when a model delegate is read', () => {
    const db: object = deniedPrismaClient('hello-world');
    expect(() => Reflect.get(db, 'user')).toThrow(DENIED_FULL);
    expect(() => Reflect.get(db, 'organization')).toThrow(DENIED_FULL);
  });

  it('throws the missing-schema message on the schema proxy', () => {
    const db = missingSchemaDb('nomad');
    expect(() => db.$queryRaw`SELECT 1`).toThrow(MISSING_SCHEMA);
    expect(() => db.$executeRaw`SELECT 1`).toThrow(MISSING_SCHEMA);
    expect(() => db.$transaction(async () => undefined)).toThrow(MISSING_SCHEMA);
  });

  it.each(PROBES)('answers the %s probe with undefined', (probe) => {
    expect(Reflect.get(deniedPrismaClient('hello-world'), probe)).toBeUndefined();
    expect(Reflect.get(missingSchemaDb('nomad'), probe)).toBeUndefined();
  });

  it('answers a symbol property with undefined', () => {
    expect(Reflect.get(missingSchemaDb('nomad'), Symbol.toStringTag)).toBeUndefined();
  });

  it('resolves to itself when awaited', async () => {
    const db = missingSchemaDb('nomad');
    await expect(Promise.resolve(db)).resolves.toBe(db);
    expect(await db).toBe(db);
  });
});
