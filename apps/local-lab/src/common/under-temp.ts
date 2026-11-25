import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';

// both spellings count: the temp dir of macOS is a symlink, and callers hold either form.
export function underTemp(path: string): boolean {
  const tmp = resolve(tmpdir());
  return [tmp, realpathSync(tmp)].some((root) => resolve(path).startsWith(root + sep));
}
