import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function packageCopy(): string {
  const workspace = tempDir('generate-workspace-');
  symlinkSync(join(packageDir, '..', '..', 'node_modules'), join(workspace, 'node_modules'), 'dir');
  const dir = join(workspace, 'plugins-config');
  for (const entry of ['package.json', 'scripts', 'src'])
    cpSync(join(packageDir, entry), join(dir, entry), { recursive: true });
  symlinkSync(join(packageDir, 'node_modules'), join(dir, 'node_modules'), 'dir');
  return dir;
}

function operatorRoot(peerRange: string | undefined, extra: Record<string, string> = {}): string {
  const dir = tempDir('generate-root-');
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: 'operator-root',
      private: true,
      dependencies: { '@acme/plugin-gen': '1.0.0' },
    }),
    'node_modules/@acme/plugin-gen/package.json': JSON.stringify({
      name: '@acme/plugin-gen',
      version: '1.0.0',
      hydraos: { id: 'gen' },
      ...(peerRange === undefined ? {} : { peerDependencies: { '@hydrahost/plugin-sdk': peerRange } }),
    }),
    ...extra,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function generate(rootDir: string): string {
  return execFileSync(process.execPath, [join(packageCopy(), 'scripts', 'generate-optional-frontend.mjs')], {
    env: { ...process.env, HYDRAOS_PLUGIN_ROOT: rootDir, HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED: 'false' },
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

describe('generate-optional-frontend', () => {
  it('reads the operator root and logs it', () => {
    const dir = operatorRoot(undefined);
    expect(generate(dir)).toContain(`generate-optional-frontend: operator root ${dir}`);
  });

  it('refuses a root that installs a shared package', () => {
    const dir = operatorRoot(undefined, { 'node_modules/.pnpm/react@19.3.1/node_modules/react/package.json': '{}' });
    expect(() => generate(dir)).toThrow(`operator root ${dir} installs react`);
  });

  it('refuses a root plugin whose SDK range excludes the hub', () => {
    expect(() => generate(operatorRoot('^99.0.0'))).toThrow('@acme/plugin-gen needs @hydrahost/plugin-sdk ^99.0.0');
  });
});
