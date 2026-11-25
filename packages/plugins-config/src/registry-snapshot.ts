import {
  type CapabilitySource,
  declaredCapabilities,
  type PluginConfigEntry,
  type PluginManifest,
} from '@hydrahost/plugin-sdk';
import type { z } from 'zod';

import type { PluginCapabilities } from './resolve-grants.js';

export interface NamedEnv {
  name: string;
  env: Record<string, string>;
}

export interface SnapshotRow {
  id: string;
  enabled: boolean;
  settings?: unknown;
  grants?: string[];
}

type RegistryEntry = PluginConfigEntry<PluginManifest<z.ZodTypeAny | undefined>>;

export function pluginEnvMatrix(
  values: Readonly<Record<string, Readonly<Record<string, string>>>>,
  pairs: readonly (readonly [string, string])[],
): NamedEnv[] {
  const envOf = (ids: readonly string[]): Record<string, string> => {
    const env: Record<string, string> = {};
    for (const id of ids) {
      const own = values[id];
      if (own === undefined) throw new Error(`no dummy values for plugin "${id}"`);
      for (const [name, value] of Object.entries(own)) {
        const previous = env[name];
        if (previous !== undefined && previous !== value) {
          throw new Error(`${name} has two dummy values ("${previous}", "${value}"); a shared variable needs one`);
        }
        env[name] = value;
      }
    }
    return env;
  };
  const ids = Object.keys(values).sort();
  return [
    { name: 'none', env: {} },
    { name: 'all', env: envOf(ids) },
    ...ids.map((id) => ({ name: `only:${id}`, env: envOf([id]) })),
    ...pairs.map(([a, b]) => ({ name: `pair:${a}+${b}`, env: envOf([a, b]) })),
  ];
}

export function snapshotRegistry(
  entries: readonly RegistryEntry[],
  capabilities: ReadonlyMap<string, PluginCapabilities>,
): SnapshotRow[] {
  return entries
    .map((entry): SnapshotRow => {
      const { id } = entry.plugin;
      return entry.enabled
        ? { id, enabled: true, settings: parsedSettings(entry), grants: grantedItems(capabilities.get(id)) }
        : { id, enabled: false };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

function parsedSettings(entry: RegistryEntry): unknown {
  const raw: unknown = 'settings' in entry ? entry.settings : undefined;
  const parsed = entry.plugin.configSchema?.safeParse(raw);
  return parsed?.success ? parsed.data : raw;
}

function grantedItems(capabilities: PluginCapabilities | undefined): string[] {
  if (capabilities === undefined) return [];
  // a new field of PluginCapabilities fails to compile here until it names its source
  const sources: Record<keyof PluginCapabilities, CapabilitySource> = {
    gates: { allowedGates: capabilities.gates },
    csp: { csp: capabilities.csp },
    dataAccess: { dataAccess: capabilities.dataAccess ? 'full' : undefined },
    publicRoutes: { routePolicy: { public: capabilities.publicRoutes } },
    staffCsp: { staffCsp: capabilities.staffCsp },
  };
  return Object.values(sources).flatMap((source) => declaredCapabilities(source));
}
