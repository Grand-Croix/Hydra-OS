// proves that plain node loads the package entry from source, as the dev hub does
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PKG_DIR = fileURLToPath(new URL('../..', import.meta.url));

describe('@repo/auth source entry in plain node', () => {
  it('loads through require', () => {
    const script = "process.stdout.write(typeof require('@repo/auth').mintApiKeyWithOrgScope);";
    const out = execFileSync(process.execPath, ['-e', script], {
      cwd: PKG_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(out).toBe('function');
  }, 60_000);
});
