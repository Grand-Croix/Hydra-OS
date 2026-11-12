import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { OVERRIDES_BEGIN, OVERRIDES_END, rootPackageJson, rootWorkspaceYaml } from './root-init.js';
import { SHARED_PACKAGES } from './shared.js';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'plugins-root.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function emptyDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'plugins-root-')));
  dirs.push(dir);
  return dir;
}

describe('rootWorkspaceYaml', () => {
  it('writes a new file with one "-" override per shared package', () => {
    expect(rootWorkspaceYaml(undefined, ['zod', '@nestjs/common']).split('\n')).toEqual(
      expect.arrayContaining(['overrides:', OVERRIDES_BEGIN, "  'zod': '-'", "  '@nestjs/common': '-'", OVERRIDES_END]),
    );
  });

  it('rewrites only the marked block', () => {
    const tail = ["  'left-pad': '1.3.0'", 'patchedDependencies:', "  '@acme/plugin@1.2.0': patches/acme.patch", ''];
    const existing = ['overrides:', OVERRIDES_BEGIN, "  'zod': '-'", OVERRIDES_END, ...tail].join('\n');
    expect(rootWorkspaceYaml(existing, ['zod', 'react'])).toBe(
      ['overrides:', OVERRIDES_BEGIN, "  'zod': '-'", "  'react': '-'", OVERRIDES_END, ...tail].join('\n'),
    );
  });

  it('refuses a file without the marked block and prints the block', () => {
    expect(() => rootWorkspaceYaml('overrides:\n', ['zod'])).toThrow(
      `add these lines under overrides:\n${OVERRIDES_BEGIN}\n  'zod': '-'\n${OVERRIDES_END}`,
    );
  });
});

describe('rootPackageJson', () => {
  it('declares a private package with no dependencies', () => {
    expect(JSON.parse(rootPackageJson())).toEqual({
      name: 'hydraos-operator-plugins',
      private: true,
      dependencies: {},
    });
  });
});

describe('pnpm plugins:root init', () => {
  it('creates the root files and keeps an existing package.json', () => {
    const dir = emptyDir();
    execFileSync(process.execPath, [script, 'init', '--dir', dir], { stdio: 'pipe' });
    expect(readFileSync(join(dir, 'pnpm-workspace.yaml'), 'utf8')).toBe(rootWorkspaceYaml(undefined, SHARED_PACKAGES));
    writeFileSync(
      join(dir, 'package.json'),
      '{"name":"mine","private":true,"dependencies":{"@acme/plugin":"1.2.0"}}\n',
    );
    execFileSync(process.execPath, [script, 'init', '--dir', dir], { stdio: 'pipe' });
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toContain('@acme/plugin');
  });

  it('refuses an unknown command', () => {
    expect(() => execFileSync(process.execPath, [script, 'add'], { stdio: 'pipe' })).toThrow(
      'usage: pnpm plugins:root init [--dir <path>]',
    );
  });
});
