import { join } from 'node:path';

import { localEnv } from '../common/local-env';

/** The `devenv` invocation cwd: devenv.nix sits at the repo root two levels above apps/local-sim —
 *  `devenv/` next to it holds only the modules and has no devenv.nix to eval. */
export function devenvRoot(): string {
  if (process.env.DEVENV_ROOT) return process.env.DEVENV_ROOT;
  const repoRoot = localEnv('ROOT') ?? join(process.cwd(), '..', 'local-sim');
  return join(repoRoot, '..', '..');
}
