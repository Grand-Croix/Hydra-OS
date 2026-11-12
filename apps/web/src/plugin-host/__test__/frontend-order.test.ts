import { readHydraosPackageMeta } from '@hydrahost/plugin-sdk';
import frontendPluginsConfig from '@hydrahost/plugins-config/frontend';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const pluginsConfigRequire = createRequire(
  join(import.meta.dirname, '../../../../../packages/plugins-config/package.json'),
);

const dependencyLists = z.object({
  dependencies: z.record(z.string()).default({}),
  optionalDependencies: z.record(z.string()).default({}),
});

const notInstalled = z.object({ code: z.literal('MODULE_NOT_FOUND') });

function installedPackageJson(name: string): unknown {
  try {
    return pluginsConfigRequire(`${name}/package.json`);
  } catch (error) {
    if (notInstalled.safeParse(error).success) return undefined;
    throw error;
  }
}

function frontendRanks(): Array<{ id: string; rank: number }> {
  const lists = dependencyLists.parse(pluginsConfigRequire('./package.json'));
  return [...Object.keys(lists.dependencies), ...Object.keys(lists.optionalDependencies)].flatMap((name) => {
    const packageJson = installedPackageJson(name);
    const meta = packageJson === undefined ? undefined : readHydraosPackageMeta(packageJson, name);
    return meta?.frontend === undefined ? [] : [{ id: meta.id, rank: meta.rank ?? Number.MAX_SAFE_INTEGER }];
  });
}

describe('frontendPluginsConfig', () => {
  it('orders the frontends by rank, then id', () => {
    const expected = frontendRanks()
      .sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1))
      .map((entry) => entry.id);

    expect(frontendPluginsConfig.map((entry) => entry.plugin.id)).toEqual(expected);
  });

  it('includes webvm-terminal in every tree', () => {
    expect(frontendPluginsConfig.map((entry) => entry.plugin.id)).toContain('webvm-terminal');
  });
});
