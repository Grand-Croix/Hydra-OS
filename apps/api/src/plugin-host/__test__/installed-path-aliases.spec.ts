// Proves that the path aliases of each installed plugin pass the boot rules against its own contract and the core
// contract, and that each old pattern reaches its target. Reads the manifests of plugins-config; no Nest boot.
import pluginsConfig from '@hydrahost/plugins-config';
import { contract } from '@repo/api-client';
import { describe, expect, it } from 'vitest';

import { buildPathAliases, contractRoutes, PathAliasTable, type ServedRoute } from '../path-alias-table';

const plugins = pluginsConfig.map(({ plugin }) => plugin);
const entries = plugins.flatMap((plugin) => (plugin.pathAliases ?? []).map((entry) => ({ pluginId: plugin.id, entry })));

function installedTable(): PathAliasTable {
  const served: ServedRoute[] = [
    ...contractRoutes(contract),
    ...plugins.flatMap((plugin) =>
      plugin.contract ? contractRoutes(plugin.contract).map((route) => ({ ...route, pluginId: plugin.id })) : [],
    ),
  ];
  const table = new PathAliasTable();
  table.load(
    buildPathAliases(
      plugins.map((plugin) => ({ pluginId: plugin.id, declared: plugin.pathAliases })),
      served,
    ),
  );
  return table;
}

function filled(pattern: string): string {
  return pattern.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, 'value-$1');
}

describe.skipIf(entries.length === 0)('path aliases of the installed plugins', () => {
  it.each(entries.map(({ pluginId, entry }) => [pluginId, entry.method, entry.from, entry.to]))(
    'plugin %s rewrites %s %s to %s',
    (_pluginId, method, from, to) => {
      expect(installedTable().match(method, filled(from))?.target).toBe(filled(to));
    },
  );
});
