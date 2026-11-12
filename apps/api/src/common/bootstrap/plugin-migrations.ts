import { PluginMigrator } from '@hydrahost/plugin-runtime';
import type { PluginManifest } from '@hydrahost/plugin-sdk';

export async function applyEnabledPluginMigrations(
  entries: readonly { enabled: boolean; plugin: PluginManifest }[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Plugin migrations require a database connection string (set DATABASE_URL).');
  }
  const manifests = entries.filter((entry) => entry.enabled).map((entry) => entry.plugin);
  await new PluginMigrator(connectionString).applyAll(manifests);
}
