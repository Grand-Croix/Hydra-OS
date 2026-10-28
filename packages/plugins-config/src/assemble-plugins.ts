import { loadLocalPluginEntries, type LoadLocalPluginEntriesOptions, type LocalPluginEntry } from './local-plugins.js';

interface RegistryEntry {
  plugin: { id: string };
}

export function appendUnclaimedLocalPlugins<T extends RegistryEntry>(
  registryEntries: readonly T[],
  claimedPackages: ReadonlySet<string>,
  localOptions: Omit<LoadLocalPluginEntriesOptions, 'claimedIds' | 'claimedPackages'> = {},
): Array<T | LocalPluginEntry> {
  return [
    ...registryEntries,
    ...loadLocalPluginEntries({
      ...localOptions,
      claimedIds: new Set(registryEntries.map((entry) => entry.plugin.id)),
      claimedPackages,
    }),
  ];
}
