import { createRequire } from 'node:module';

import { pluginCandidates } from './candidates.js';
import { packageFolder, readPackageKeys } from './discover.js';
import { aliasForceBoss } from './edition-env.js';
import { enableOf } from './enable.js';

export interface ResolvedPluginDocs {
  packageName: string;
  id: string;
  label: string;
  dir: string;
}

const logger = { warn: (message: string) => console.warn(`resolvePluginDocs: ${message}`) };

export function resolvePluginDocs(
  options: { env?: NodeJS.ProcessEnv; cwd?: string; requireFn?: NodeJS.Require } = {},
): ResolvedPluginDocs[] {
  const requireFn = options.requireFn ?? createRequire(import.meta.url);
  const env = aliasForceBoss(options.env ?? process.env, (spec) => requireFn.resolve(spec));
  const { config, candidates } = pluginCandidates({ env, cwd: options.cwd, requireFn, logger });
  const enable = enableOf(config, env);

  return readPackageKeys(candidates)
    .sort((a, b) => a.meta.id.localeCompare(b.meta.id))
    .flatMap((key) => {
      const docs = key.meta.docs;
      if (docs === undefined || enable(key) === false) return [];
      return [
        {
          packageName: key.name,
          id: key.meta.id,
          label: docs.label ?? key.meta.id,
          dir: packageFolder(key.packageJson, key.name, 'docs dir', docs.dir),
        },
      ];
    });
}
