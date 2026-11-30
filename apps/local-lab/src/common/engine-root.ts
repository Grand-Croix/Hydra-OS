import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { localEnv } from './local-env';

let cached: string | undefined;

export function engineRoot(): string {
  if (cached !== undefined) return cached;
  const root = localEnv('ROOT') ?? join(process.cwd(), '..', 'local-sim');
  const sentinel = join(root, 'scripts', 'local', 'fleet.py');
  if (!existsSync(sentinel)) {
    throw new Error(
      `local-sim engine not found at '${root}' (expected ${sentinel}). ` +
        'Set LOCAL_HYDRAOS_ROOT to the apps/local-sim directory.',
    );
  }
  cached = root;
  return cached;
}

export function resetEngineRootCache(): void {
  cached = undefined;
}
