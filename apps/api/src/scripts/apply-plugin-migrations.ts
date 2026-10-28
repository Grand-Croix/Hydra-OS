import { PluginMigrator } from '@hydrahost/plugin-runtime';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getErrorMessage } from '../common/error-utils';
import { manifestsToMigrate, readPluginList, resolvePluginsFileOverride } from './apply-plugin-migrations.helpers';

const REPO_ROOT = join(__dirname, '..', '..', '..', '..');

function pinLocalPluginsFile(): void {
  const override = resolvePluginsFileOverride({
    configuredPath: process.env.BROKKR_PLUGINS_FILE ?? '',
    cwdHasFile: existsSync(join(process.cwd(), 'hydraos.config.json')),
    rootHasFile: existsSync(join(REPO_ROOT, 'hydraos.config.json')),
    rootFile: join(REPO_ROOT, 'hydraos.config.json'),
  });
  if (override !== undefined) process.env.BROKKR_PLUGINS_FILE = override;
}

// pg trusts its own root list and ignores NODE_EXTRA_CA_CERTS.
function extraCa(): string | undefined {
  const path = process.env.NODE_EXTRA_CA_CERTS?.trim() ?? '';
  if (path === '') return undefined;
  return readFileSync(path, 'utf8');
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim() ?? '';
  if (connectionString === '') throw new Error('DATABASE_URL is required');
  pinLocalPluginsFile();
  const loaded: unknown = await import('@hydrahost/plugins-config');
  const manifests = manifestsToMigrate(readPluginList(loaded));
  const names = manifests.map((manifest) => manifest.id).join(', ');
  console.info(`Applying plugin migrations for ${names === '' ? '(none)' : names}`);
  await new PluginMigrator(connectionString, console, extraCa()).applyAll(manifests);
}

main().catch((error: unknown) => {
  console.error(getErrorMessage(error));
  process.exitCode = 1;
});
