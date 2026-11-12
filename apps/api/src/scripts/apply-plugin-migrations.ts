import { PluginMigrator } from '@hydrahost/plugin-runtime';

import { getErrorMessage } from '../common/error-utils';
import { manifestsToMigrate, readPluginList } from './apply-plugin-migrations.helpers';
import { readExtraCa } from './extra-ca';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim() ?? '';
  if (connectionString === '') throw new Error('DATABASE_URL is required');
  const loaded: unknown = await import('@hydrahost/plugins-config');
  const manifests = manifestsToMigrate(readPluginList(loaded));
  const names = manifests.map((manifest) => manifest.id).join(', ');
  console.info(`Applying plugin migrations for ${names === '' ? '(none)' : names}`);
  await new PluginMigrator(connectionString, console, readExtraCa()).applyAll(manifests);
}

main().catch((error: unknown) => {
  console.error(getErrorMessage(error));
  process.exitCode = 1;
});
