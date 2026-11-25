import type { PluginDb, PluginSchemaTransactionalDb } from '@hydrahost/plugin-sdk';

// what Nest, `await`, serializers and test matchers read off a provider value before any plugin code runs
const PROBED_PROPERTIES = new Set<string>([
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
]);

/** A stand-in for a db token the plugin may not use: reading any member throws the denial, so a plugin typed as the
 * full client fails on `db.user`, not on an opaque `undefined` further down. */
export function deniedPluginToken<T extends object>(message: string): T {
  const target: T = Object.create(null);
  return new Proxy(target, {
    get(_target, property) {
      if (typeof property !== 'string' || PROBED_PROPERTIES.has(property)) return undefined;
      throw new Error(message);
    },
  });
}

export function deniedPrismaClient(pluginId: string): PluginDb {
  return deniedPluginToken(
    `Plugin "${pluginId}" injects PLUGIN_PRISMA_CLIENT without dataAccess: 'full' in its manifest and the db:full grant`,
  );
}

export function missingSchemaDb(pluginId: string): PluginSchemaTransactionalDb {
  return deniedPluginToken(`Plugin "${pluginId}" has no schemaName, so PLUGIN_SCHEMA_DB is not available`);
}
