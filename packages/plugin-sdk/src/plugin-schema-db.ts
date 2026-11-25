import type { PluginTransactionalDb } from './plugin-db';

/** @experimental */
export const PLUGIN_SCHEMA_DB = Symbol.for('@hydrahost/plugin-sdk/SCHEMA_DB');

/** A client whose `search_path` is the plugin's own schema, so a bare table name resolves there. Tagged templates only: no `$queryRawUnsafe`, no `$executeRawUnsafe`, no model delegates. The connection runs as the host role, so a fully qualified `public."Device"` still resolves; this is not a privilege boundary.
 * @experimental */
export interface PluginSchemaDb {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}

/** The interactive-transaction budget of `PluginTransactionalDb`, derived because that file's unexported interface is part of the stable report.
 * @experimental */
export type PluginTransactionOptions = NonNullable<Parameters<PluginTransactionalDb['$transaction']>[1]>;

/** Prisma interactive transactions omit `$transaction` on the callback client.
 * @experimental */
export type PluginSchemaTransactionalDb = PluginSchemaDb & {
  $transaction<T>(fn: (tx: PluginSchemaDb) => Promise<T>, options?: PluginTransactionOptions): Promise<T>;
};
