import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Creates `dir` owner-only, or tightens an existing one to 0700. */
export function ensureSecretDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

/** The lab's one private tmp-then-rename writer; a caller serializes concurrent writers of one path. */
export function writeSecretFile(path: string, text: string): void {
  ensureSecretDir(dirname(path));
  const tmp = `${path}.tmp`;
  // a crashed write's tmp may be read-only or wider than 0600; writing through it fails or keeps that mode
  rmSync(tmp, { force: true });
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, path);
  chmodSync(path, 0o600);
}
