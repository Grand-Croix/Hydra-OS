// Proves the package.json `bin` targets start under plain Node (no tsx), where a workspace import resolving to raw
// .ts (@repo/utils' enums) crashes at load. Rebuilds the bins as `build` does; admin commands are a separate package.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const cliRoot = fileURLToPath(new URL('../../..', import.meta.url));

function runNode(args: string[]) {
  return spawnSync(process.execPath, args, {
    cwd: cliRoot,
    encoding: 'utf8',
    input: '',
    env: {
      ...process.env,
      BROKKR_API_URL: 'http://127.0.0.1:9/api/v1',
      HYDRAOS_API_KEY: 'unused',
      BROKKR_NO_ADMIN: '1',
    },
    timeout: 120_000,
  });
}

describe('built cli bins under plain node', () => {
  beforeAll(() => {
    const build = runNode(['build-node.mjs', '--dist']);
    expect(build.stderr).toBe('');
    expect(build.status).toBe(0);
  }, 120_000);

  it('dist/index.js prints the top-level help', () => {
    const result = runNode(['dist/index.js', '--help']);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: brokkr [options] [command]');
  });

  it('dist/index.js prints help for a command module that imports @repo/utils', () => {
    const result = runNode(['dist/index.js', 'dcim', 'servers:settings', '--help']);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: brokkr dcim servers:settings');
  });

  it('dist/mcp/index.js links its tool modules and exits cleanly when stdin closes', () => {
    const result = runNode(['dist/mcp/index.js']);
    expect(result.stderr).not.toContain('ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX');
    expect(result.status).toBe(0);
  });
});
