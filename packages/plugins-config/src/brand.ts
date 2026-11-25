import { createRequire } from 'node:module';
import { dirname } from 'node:path';

import { pluginCandidates } from './candidates.js';
import { packageFolder, readPackageKeys, requireFor } from './discover.js';
import { aliasForceBoss } from './edition-env.js';
import { enableOf } from './enable.js';

export interface ResolvedBrand {
  packageName: string;
  name: string;
  packageDir: string;
  entryPath: string;
  iconsDir?: string;
}

const logger = { warn: (message: string) => console.warn(`resolveBrand: ${message}`) };

export function resolveBrand(
  options: { env?: NodeJS.ProcessEnv; cwd?: string; requireFn?: NodeJS.Require } = {},
): ResolvedBrand | null {
  const requireFn = options.requireFn ?? createRequire(import.meta.url);
  const env = aliasForceBoss(options.env ?? process.env, (spec) => requireFn.resolve(spec));
  const { config, candidates } = pluginCandidates({ env, cwd: options.cwd, requireFn, logger });
  const keys = readPackageKeys(candidates).filter((key) => key.meta.brand !== undefined);

  const enable = enableOf(config, env);
  const enabled = new Map(keys.map((key) => [key.name, enable(key) === true]));

  const winners = keys.filter((key) => enabled.get(key.name) === true).sort((a, b) => a.name.localeCompare(b.name));
  if (winners.length > 1) {
    throw new Error(`brand is provided by both ${winners.map((key) => key.name).join(' and ')}; disable one of them`);
  }
  const [key] = winners;
  const brand = key?.meta.brand;
  if (key === undefined || brand === undefined) return null;
  const packageDir = dirname(key.packageJson);
  return {
    packageName: key.name,
    name: brand.name,
    packageDir,
    entryPath: resolveEntry(requireFor(candidates, key.installedIn), key.name, brand.entry),
    ...(brand.icons === undefined
      ? {}
      : { iconsDir: packageFolder(key.packageJson, key.name, 'brand icons', brand.icons) }),
  };
}

function resolveEntry(requireFn: NodeJS.Require, name: string, entry: string): string {
  try {
    return requireFn.resolve(`${name}${entry.slice(1)}`);
  } catch {
    throw new Error(`${name}: brand entry ${entry} does not resolve`);
  }
}
