import type { PluginManifest } from '@hydrahost/plugin-sdk';
import { isRecord } from '@repo/utils';

export function manifestsToMigrate<T extends { schemaName?: string }>(
  entries: readonly { enabled?: boolean; plugin: T }[],
): T[] {
  return entries.flatMap((entry) => (entry.plugin.schemaName !== undefined ? [entry.plugin] : []));
}

function isManifest(value: unknown): value is PluginManifest {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.version === 'string';
}

function isEntryList(value: unknown): value is ReadonlyArray<{ plugin: PluginManifest }> {
  return Array.isArray(value) && value.every((entry) => isRecord(entry) && isManifest(entry.plugin));
}

export function readPluginList(loaded: unknown): ReadonlyArray<{ plugin: PluginManifest }> {
  if (isEntryList(loaded)) return loaded;
  if (isRecord(loaded) && isEntryList(loaded.default)) return loaded.default;
  throw new Error('plugins-config did not export a plugin list');
}

export function resolvePluginsFileOverride(input: {
  configuredPath: string;
  cwdHasFile: boolean;
  rootHasFile: boolean;
  rootFile: string;
}): string | undefined {
  if (input.configuredPath.trim() !== '') return undefined;
  if (input.cwdHasFile || !input.rootHasFile) return undefined;
  return input.rootFile;
}
